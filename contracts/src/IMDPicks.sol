// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

/// The IMD Intake (v2): takes a payment and an ask in one transaction and calls back with the result.
interface IIntake {
    struct Callback {
        address target;
        bytes4 selector;
    }

    function requestWithFailure(
        bytes32 action,
        bytes calldata body,
        Callback calldata callback,
        bytes4 onFailure,
        address asset,
        uint256 amount
    ) external returns (bytes32 requestId);
}

/// @title IMD Burn Vault: the permanent burn sink for IMD PICKS
/// @notice This contract has no functions, no fallback, no owner and no way to approve or transfer. The IMD token
/// has no burn function, so IMD sent here is out of circulation for good. balanceOf(vault) is the total burned.
contract IMDBurnVault {}

/// @title IMD PICKS v3: game slips
/// @notice One purchase = one slip of 1 to MAX_GAMES upcoming games = exactly 1 IMD in total, split
/// 50% / 25% / 25%: 0.5 IMD pays the IMD Swarm (job.open on the IMD Intake) to research every game on the
/// slip, 0.25 IMD goes straight to the developer wallet and 0.25 IMD is burned permanently (sent to the
/// function-less IMDBurnVault this contract creates). The buyer picks games only, never outcomes. The result's hash and URI come back
/// onchain. A failed or missing report is refunded in full (1 IMD) from a refund reserve that must cover
/// every open slip before a new one is accepted.
/// @dev No owner, no upgrade, no pause, no fee switch. Everything that matters is immutable.
contract IMDPicks {
    // ------------------------------------------------------------------ constants
    bytes32 public constant ACTION = "job.open@job-1";
    uint256 public constant PRICE = 1e18;
    uint256 public constant SWARM_SHARE = 5e17;
    /// The developer's share, sent to `creator` (the developer wallet).
    uint256 public constant CREATOR_SHARE = 25e16;
    /// Burned on every purchase: sent to `burnVault`, which can never move it.
    uint256 public constant BURN_SHARE = 25e16;
    /// The most games one slip may hold. Disclosed in the site before payment.
    uint256 public constant MAX_GAMES = 14;
    /// A slip with no result after this long can be refunded by its buyer.
    uint256 public constant RESULT_TIMEOUT = 14 days;
    uint256 public constant MAX_SELF_EXCLUSION = 3650 days;
    uint8 public constant LEAGUE_COUNT = 11;
    uint256 public constant MAX_LABEL = 120;

    // ------------------------------------------------------------------ immutables
    IERC20 public immutable imd;
    IIntake public immutable intake;
    address public immutable creator;
    /// Created in the constructor. It has no code paths, so IMD sent to it is burned for good.
    address public immutable burnVault;

    // ------------------------------------------------------------------ state
    enum Status {
        None,
        Pending,
        Delivered,
        Failed,
        Refunded
    }

    /// One game as the buyer submits it. Games must be sorted by strictly ascending eventKeyOf.
    struct Game {
        uint8 league;
        uint64 eventId;
        uint64 competitionId;
        string label;
    }

    /// One game as stored: fits one storage slot.
    struct GameRef {
        uint8 league;
        uint64 eventId;
        uint64 competitionId;
    }

    struct Purchase {
        address buyer;
        uint64 paidAt;
        Status status;
        uint8 gameCount;
        bytes32 slipKey;
        bytes32 resultHash;
        string uri;
    }

    mapping(bytes32 requestId => Purchase) internal _purchases;
    mapping(bytes32 requestId => GameRef[]) internal _games;
    /// buyer => slipKey => the request that bought it (zero when never bought)
    mapping(address buyer => mapping(bytes32 slipKey => bytes32 requestId)) public requestOf;
    mapping(address buyer => bytes32[]) internal _byBuyer;
    bytes32[] internal _all;
    /// Buyer-chosen lockout: no purchases until this time. It cannot be shortened.
    mapping(address buyer => uint64) public excludedUntil;
    /// IMD held back for refunds of slips that are pending or failed and unclaimed.
    uint256 public liabilities;
    /// IMD burned by purchases so far (equals the vault balance unless someone else sends it IMD).
    uint256 public totalBurned;
    uint256 private _lock = 1;

    // ------------------------------------------------------------------ events
    event Purchased(address indexed buyer, bytes32 indexed requestId, bytes32 indexed slipKey, uint8 gameCount);
    event SlipGame(
        bytes32 indexed requestId, uint8 index, uint8 league, uint64 eventId, uint64 competitionId, string label
    );
    event Delivered(bytes32 indexed requestId, bytes32 resultHash, string uri);
    event AnalysisFailed(bytes32 indexed requestId, uint8 status, bytes32 reason);
    event Refunded(bytes32 indexed requestId, address indexed buyer, uint256 amount);
    event ReserveFunded(address indexed from, uint256 amount);
    event SurplusWithdrawn(uint256 amount);
    event Burned(bytes32 indexed requestId, uint256 amount);
    event SelfExcluded(address indexed buyer, uint64 until);

    // ------------------------------------------------------------------ errors
    error UnknownLeague();
    error BadLabel();
    error BadSlipSize(uint256 count);
    error UnsortedOrDuplicate(uint256 index);
    error AlreadyPurchased(bytes32 requestId);
    error SelfExclusionActive(uint64 until);
    error ReserveTooLow(uint256 needed, uint256 held);
    error NotIntake();
    error NotBuyer();
    error NotRefundable();
    error NotCreator();
    error TooLong();
    error TransferFailed();
    error Reentrant();
    error DuplicateRequest();
    error ZeroAddress();

    modifier nonReentrant() {
        if (_lock != 1) revert Reentrant();
        _lock = 2;
        _;
        _lock = 1;
    }

    constructor(IERC20 imd_, IIntake intake_, address creator_) {
        if (address(imd_) == address(0) || address(intake_) == address(0) || creator_ == address(0)) {
            revert ZeroAddress();
        }
        imd = imd_;
        intake = intake_;
        creator = creator_;
        burnVault = address(new IMDBurnVault());
    }

    // ------------------------------------------------------------------ buying
    /// @notice Pay 1 IMD for one Swarm report covering every game on the slip. Approve 1 IMD first.
    /// @param games 1 to MAX_GAMES games, sorted by strictly ascending eventKeyOf (which also rules out repeats)
    function buy(Game[] calldata games) external nonReentrant returns (bytes32 requestId) {
        uint64 until = excludedUntil[msg.sender];
        if (until > block.timestamp) revert SelfExclusionActive(until);
        bytes32 slipKey = _checkSlip(games);
        bytes32 prior = requestOf[msg.sender][slipKey];
        if (prior != bytes32(0) && _purchases[prior].status != Status.Refunded) revert AlreadyPurchased(prior);

        // Every open slip must stay refundable: the reserve held here covers them all.
        uint256 held = imd.balanceOf(address(this));
        if (held < liabilities + PRICE) revert ReserveTooLow(liabilities + PRICE, held);

        _pull(msg.sender, PRICE);
        _send(creator, CREATOR_SHARE);
        _send(burnVault, BURN_SHARE);
        if (!imd.approve(address(intake), SWARM_SHARE)) revert TransferFailed();
        requestId = intake.requestWithFailure(
            ACTION,
            bodyOf(games),
            IIntake.Callback({target: address(this), selector: this.onResult.selector}),
            this.onFailure.selector,
            address(imd),
            SWARM_SHARE
        );
        if (requestId == bytes32(0) || _purchases[requestId].status != Status.None) revert DuplicateRequest();

        Purchase storage p = _purchases[requestId];
        p.buyer = msg.sender;
        p.paidAt = uint64(block.timestamp);
        p.status = Status.Pending;
        p.gameCount = uint8(games.length);
        p.slipKey = slipKey;
        GameRef[] storage refs = _games[requestId];
        for (uint256 i; i < games.length; i++) {
            Game calldata g = games[i];
            refs.push(GameRef({league: g.league, eventId: g.eventId, competitionId: g.competitionId}));
            emit SlipGame(requestId, uint8(i), g.league, g.eventId, g.competitionId, g.label);
        }
        requestOf[msg.sender][slipKey] = requestId;
        _byBuyer[msg.sender].push(requestId);
        _all.push(requestId);
        liabilities += PRICE;
        totalBurned += BURN_SHARE;

        emit Burned(requestId, BURN_SHARE);
        emit Purchased(msg.sender, requestId, slipKey, uint8(games.length));
    }

    // ------------------------------------------------------------------ intake callbacks
    /// @notice The Intake hands over a finished job: keccak-256 of result.json and where it lives.
    function onResult(bytes32 requestId, bytes32 resultHash, string calldata uri) external {
        if (msg.sender != address(intake)) revert NotIntake();
        Purchase storage p = _purchases[requestId];
        if (p.status != Status.Pending) return; // unknown, refunded or settled: nothing to do
        p.status = Status.Delivered;
        p.resultHash = resultHash;
        p.uri = uri;
        liabilities -= PRICE;
        emit Delivered(requestId, resultHash, uri);
    }

    /// @notice The Intake reports a refusal (status 1) or no result (status 2). Moves no value:
    /// the buyer claims the refund in a later call.
    function onFailure(bytes32 requestId, uint8 status, bytes32 reason, uint16, uint16, bytes calldata) external {
        if (msg.sender != address(intake)) revert NotIntake();
        Purchase storage p = _purchases[requestId];
        if (p.status != Status.Pending) return;
        p.status = Status.Failed;
        emit AnalysisFailed(requestId, status, reason);
    }

    // ------------------------------------------------------------------ refunds and reserve
    /// @notice Refund the full 1 IMD for a failed report, or one with no result after RESULT_TIMEOUT.
    function claimRefund(bytes32 requestId) external nonReentrant {
        Purchase storage p = _purchases[requestId];
        if (p.buyer != msg.sender) revert NotBuyer();
        bool late = p.status == Status.Pending && block.timestamp > uint256(p.paidAt) + RESULT_TIMEOUT;
        if (p.status != Status.Failed && !late) revert NotRefundable();
        p.status = Status.Refunded;
        liabilities -= PRICE;
        _send(msg.sender, PRICE);
        emit Refunded(requestId, msg.sender, PRICE);
    }

    /// @notice Anyone may add IMD to the refund reserve. It can only leave as a refund or as surplus to the creator.
    function fundReserve(uint256 amount) external nonReentrant {
        _pull(msg.sender, amount);
        emit ReserveFunded(msg.sender, amount);
    }

    /// @notice The creator may take back reserve that no open slip could need.
    function withdrawSurplus(uint256 amount) external nonReentrant {
        if (msg.sender != creator) revert NotCreator();
        uint256 held = imd.balanceOf(address(this));
        if (held < liabilities + amount) revert ReserveTooLow(liabilities + amount, held);
        _send(creator, amount);
        emit SurplusWithdrawn(amount);
    }

    // ------------------------------------------------------------------ responsible play
    /// @notice Lock your own wallet out of purchases for `duration` seconds. It can be extended, never shortened.
    function selfExclude(uint64 duration) external {
        if (duration > MAX_SELF_EXCLUSION) revert TooLong();
        uint64 until = uint64(block.timestamp) + duration;
        if (until > excludedUntil[msg.sender]) excludedUntil[msg.sender] = until;
        emit SelfExcluded(msg.sender, excludedUntil[msg.sender]);
    }

    // ------------------------------------------------------------------ views
    function purchase(bytes32 requestId) external view returns (Purchase memory) {
        return _purchases[requestId];
    }

    function gamesOf(bytes32 requestId) external view returns (GameRef[] memory) {
        return _games[requestId];
    }

    function purchasesOf(address buyer) external view returns (bytes32[] memory) {
        return _byBuyer[buyer];
    }

    function purchaseCount() external view returns (uint256) {
        return _all.length;
    }

    function purchaseIds(uint256 offset, uint256 limit) external view returns (bytes32[] memory ids) {
        uint256 n = _all.length;
        if (offset >= n) return new bytes32[](0);
        uint256 end = offset + limit > n ? n : offset + limit;
        ids = new bytes32[](end - offset);
        for (uint256 i = offset; i < end; i++) ids[i - offset] = _all[i];
    }

    /// @notice How many more slips the reserve can cover right now.
    function openSlots() external view returns (uint256) {
        uint256 held = imd.balanceOf(address(this));
        return held > liabilities ? (held - liabilities) / PRICE : 0;
    }

    function eventKeyOf(uint8 league, uint64 eventId, uint64 competitionId) public pure returns (bytes32) {
        return keccak256(abi.encode(league, eventId, competitionId));
    }

    /// @notice keccak-256 over the slip's sorted event keys, packed. Same games = same slip, whatever the order chosen.
    function slipKeyOf(bytes32[] memory sortedKeys) public pure returns (bytes32) {
        return keccak256(abi.encodePacked(sortedKeys));
    }

    /// @notice ESPN API path and display name for each supported league.
    function leagueOf(uint8 league) public pure returns (string memory path, string memory name) {
        if (league == 0) return ("mma/ufc", "UFC");
        if (league == 1) return ("hockey/nhl", "NHL");
        if (league == 2) return ("football/nfl", "NFL");
        if (league == 3) return ("basketball/nba", "NBA");
        if (league == 4) return ("baseball/mlb", "MLB");
        if (league == 5) return ("soccer/eng.1", "Premier League");
        if (league == 6) return ("soccer/esp.1", "LaLiga");
        if (league == 7) return ("soccer/uefa.champions", "UEFA Champions League");
        if (league == 8) return ("soccer/usa.1", "MLS");
        if (league == 9) return ("tennis/atp", "ATP tennis");
        if (league == 10) return ("tennis/wta", "WTA tennis");
        revert UnknownLeague();
    }

    /// @notice The exact job body sent to the IMD Intake: compact JSON, fixed skill, fixed outputs.
    function bodyOf(Game[] calldata games) public pure returns (bytes memory b) {
        b = abi.encodePacked(
            '{"objective":"IMD Picks paid research report for a slip of ',
            _u(games.length),
            " upcoming games chosen by the buyer, who selected games only and no outcomes. Games: "
        );
        for (uint256 i; i < games.length; i++) {
            Game calldata g = games[i];
            (string memory path, string memory name) = leagueOf(g.league);
            b = abi.encodePacked(
                b,
                "(",
                _u(i + 1),
                ") ",
                name,
                ": ",
                g.label,
                ", ESPN ",
                path,
                " event ",
                _u(g.eventId),
                " competition ",
                _u(g.competitionId),
                ". "
            );
        }
        b = abi.encodePacked(
            b,
            "Public data per game: https://site.api.espn.com/apis/site/v2/sports/<path>/summary?event=<event>. ",
            "Independently research current online statistics, injuries, lineups, health, weather, fatigue and travel, experience, tactics, news, odds and market movements for every game. ",
            "Use specialized agents: a winner analyst, a spread analyst, a totals analyst and a player props analyst evaluate each game independently; a challenger attacks every conclusion; a consensus agent reconciles them. ",
            "Never fabricate data: write null for any figure you could not find, cite only sources you opened, and never guarantee results. Recommend No bet whenever no market shows a positive expected value with reasonable certainty. ",
            "Write artifacts/report.json as one JSON object with keys version (2), games and combined. games is an array in slip order; each item has league, eventId, competitionId, matchup, start, recommendation (bet or no bet), bestMarket (winner, spread, total, prop or none), uncertainty (low, medium or high), summary, ",
            "markets (array of objects with market, selection, line, americanOdds, bookmaker, probability, low, high, impliedProbability, expectedValue per 1 unit staked, verdict bet or no bet, reasoning), ",
            "factors (object with statistics, injuries, lineups, health, weather, fatigue, experience, tactics, news, odds, marketMovement), agents (array of role and conclusion), challenges (array of strings), consensus, and sources (array of url, title, retrievedAt). ",
            "combined has probability, low and high for all bet recommendations winning together, correlation (text), correlatedPairs (array of a, b, note), risk (low, medium or high), riskNotes and recommendation. ",
            "Write artifacts/report.md with the full reasoning, a risk section and every source. If a game cannot be found or has started, mark it no bet and say so.",
            '","skill":"research-report","outputs":[{"name":"report","path":"artifacts/report.json","mediaType":"application/json"},{"name":"analysis","path":"artifacts/report.md","mediaType":"text/markdown"}]}'
        );
    }

    // ------------------------------------------------------------------ internals
    function _checkSlip(Game[] calldata games) internal pure returns (bytes32) {
        uint256 n = games.length;
        if (n == 0 || n > MAX_GAMES) revert BadSlipSize(n);
        bytes32[] memory keys = new bytes32[](n);
        for (uint256 i; i < n; i++) {
            Game calldata g = games[i];
            if (g.league >= LEAGUE_COUNT) revert UnknownLeague();
            _checkLabel(g.label);
            keys[i] = eventKeyOf(g.league, g.eventId, g.competitionId);
            if (i > 0 && uint256(keys[i]) <= uint256(keys[i - 1])) revert UnsortedOrDuplicate(i);
        }
        return slipKeyOf(keys);
    }

    /// Letters, digits, space and . , ' & - ( ) / : only, so the body is always valid JSON.
    function _checkLabel(string calldata label) internal pure {
        bytes calldata b = bytes(label);
        if (b.length == 0 || b.length > MAX_LABEL) revert BadLabel();
        for (uint256 i; i < b.length; i++) {
            bytes1 c = b[i];
            bool ok = (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c == " "
                || c == "." || c == "," || c == "'" || c == "&" || c == "-" || c == "(" || c == ")" || c == "/"
                || c == ":";
            if (!ok) revert BadLabel();
        }
    }

    function _u(uint256 v) internal pure returns (string memory) {
        if (v == 0) return "0";
        uint256 len;
        for (uint256 t = v; t != 0; t /= 10) len++;
        bytes memory out = new bytes(len);
        while (v != 0) {
            out[--len] = bytes1(uint8(48 + (v % 10)));
            v /= 10;
        }
        return string(out);
    }

    function _pull(address from, uint256 amount) internal {
        (bool ok, bytes memory ret) =
            address(imd).call(abi.encodeCall(IERC20.transferFrom, (from, address(this), amount)));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed();
    }

    function _send(address to, uint256 amount) internal {
        (bool ok, bytes memory ret) = address(imd).call(abi.encodeCall(IERC20.transfer, (to, amount)));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed();
    }
}
