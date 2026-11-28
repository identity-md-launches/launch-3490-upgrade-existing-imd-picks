// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {TestBase} from "./Vm.sol";
import {MockIMD, MockIntake} from "./Mocks.sol";
import {IMDPicks, IERC20, IIntake} from "../src/IMDPicks.sol";

contract IMDPicksTest is TestBase {
    address constant CREATOR = 0x83027AD9d0D5374335086c539dADD1db983441B0;
    address constant ALICE = address(0xA11CE);
    address constant BOB = address(0xB0B);
    MockIMD imd;
    MockIntake intake;
    IMDPicks picks;

    function setUp() public {
        imd = new MockIMD();
        intake = new MockIntake();
        picks = new IMDPicks(IERC20(address(imd)), IIntake(address(intake)), CREATOR);
        imd.mint(ALICE, 10e18);
        imd.mint(BOB, 10e18);
        imd.mint(address(this), 100e18);
        imd.approve(address(picks), 3e18);
        picks.fundReserve(3e18); // reserve covers three open slips
    }

    /// A slip of NBA games with these event ids, sorted the way the contract requires.
    function _slip(uint64[] memory ids) internal view returns (IMDPicks.Game[] memory g) {
        g = new IMDPicks.Game[](ids.length);
        for (uint256 i; i < ids.length; i++) g[i] = IMDPicks.Game(3, ids[i], ids[i], "Boston Celtics at New York Knicks");
        for (uint256 i = 1; i < g.length; i++) {
            for (uint256 j = i; j > 0; j--) {
                if (uint256(_key(g[j])) < uint256(_key(g[j - 1]))) (g[j], g[j - 1]) = (g[j - 1], g[j]);
            }
        }
    }

    function _key(IMDPicks.Game memory x) internal view returns (bytes32) {
        return picks.eventKeyOf(x.league, x.eventId, x.competitionId);
    }

    function _ids(uint64 a) internal pure returns (uint64[] memory r) {
        r = new uint64[](1);
        r[0] = a;
    }

    function _ids(uint64 a, uint64 b, uint64 c) internal pure returns (uint64[] memory r) {
        r = new uint64[](3);
        (r[0], r[1], r[2]) = (a, b, c);
    }

    function _buy(address who, IMDPicks.Game[] memory g) internal returns (bytes32 id) {
        vm.startPrank(who);
        imd.approve(address(picks), 1e18);
        id = picks.buy(g);
        vm.stopPrank();
    }

    function test_one_price_for_whole_slip() public {
        uint256 c0 = imd.balanceOf(CREATOR);
        bytes32 id = _buy(ALICE, _slip(_ids(401, 402, 403)));
        assertEq(imd.balanceOf(ALICE), 9e18, "buyer pays exactly 1 IMD for three games");
        assertEq(imd.balanceOf(CREATOR) - c0, 25e16, "developer gets 0.25 IMD (25%)");
        assertEq(imd.balanceOf(intake.treasury()), 5e17, "swarm gets 0.5 IMD (50%)");
        assertEq(imd.balanceOf(picks.burnVault()), 25e16, "0.25 IMD (25%) burned");
        assertEq(picks.totalBurned(), 25e16, "burn counted");
        assertEq(picks.SWARM_SHARE() + picks.CREATOR_SHARE() + picks.BURN_SHARE(), picks.PRICE(), "shares sum to 1 IMD");
        assertTrue(picks.burnVault().code.length > 0, "vault is a contract");
        (bool moved,) = picks.burnVault().call(abi.encodeWithSignature("transfer(address,uint256)", ALICE, 1));
        assertTrue(!moved, "the vault has no function that could move burned IMD");
        assertEq(imd.balanceOf(address(picks)), 3e18, "contract keeps none of the payment");
        assertEq(imd.allowance(address(picks), address(intake)), 0, "no leftover allowance");
        assertTrue(intake.lastAction() == bytes32("job.open@job-1"), "action id");
        (address t, bytes4 s) = intake.lastCallback();
        assertTrue(t == address(picks) && s == bytes4(0x4374622e), "result selector");
        assertTrue(intake.lastOnFailure() == bytes4(0x5a0df71e), "failure selector");
        assertEq(picks.liabilities(), 1e18, "one liability per slip");
        assertEq(picks.gamesOf(id).length, 3, "games stored");
        assertEq(picks.purchase(id).gameCount, 3, "game count");
    }

    function test_slip_size_limits() public {
        vm.startPrank(ALICE);
        imd.approve(address(picks), 1e18);
        vm.expectRevert(abi.encodeWithSelector(IMDPicks.BadSlipSize.selector, 0));
        picks.buy(new IMDPicks.Game[](0));
        uint64[] memory fifteen = new uint64[](15);
        for (uint64 i; i < 15; i++) fifteen[i] = 100 + i;
        IMDPicks.Game[] memory g = _slip(fifteen);
        vm.expectRevert(abi.encodeWithSelector(IMDPicks.BadSlipSize.selector, 15));
        picks.buy(g);
        vm.stopPrank();
        uint64[] memory fourteen = new uint64[](14);
        for (uint64 i; i < 14; i++) fourteen[i] = 100 + i;
        _buy(ALICE, _slip(fourteen)); // fourteen is the disclosed maximum
    }

    function test_unsorted_or_repeated_games_revert() public {
        IMDPicks.Game[] memory g = _slip(_ids(1, 2, 3));
        (g[0], g[1]) = (g[1], g[0]);
        vm.startPrank(ALICE);
        imd.approve(address(picks), 1e18);
        vm.expectRevert(abi.encodeWithSelector(IMDPicks.UnsortedOrDuplicate.selector, 1));
        picks.buy(g);
        IMDPicks.Game[] memory d = new IMDPicks.Game[](2);
        d[0] = IMDPicks.Game(3, 7, 7, "A at B");
        d[1] = IMDPicks.Game(3, 7, 7, "A at B");
        vm.expectRevert(abi.encodeWithSelector(IMDPicks.UnsortedOrDuplicate.selector, 1));
        picks.buy(d);
        vm.stopPrank();
    }

    function test_duplicate_slip_reverts() public {
        bytes32 id = _buy(ALICE, _slip(_ids(401, 402, 403)));
        IMDPicks.Game[] memory again = _slip(_ids(403, 401, 402)); // same games, chosen in another order
        vm.startPrank(ALICE);
        imd.approve(address(picks), 1e18);
        vm.expectRevert(abi.encodeWithSelector(IMDPicks.AlreadyPurchased.selector, id));
        picks.buy(again);
        vm.stopPrank();
        _buy(ALICE, _slip(_ids(401, 402))); // a different slip is a different purchase
        _buy(BOB, _slip(_ids(401, 402, 403))); // another wallet may buy the same slip
    }

    function _ids(uint64 a, uint64 b) internal pure returns (uint64[] memory r) {
        r = new uint64[](2);
        (r[0], r[1]) = (a, b);
    }

    function test_reserve_must_cover_open_slips() public {
        _buy(ALICE, _slip(_ids(1)));
        _buy(ALICE, _slip(_ids(2)));
        _buy(ALICE, _slip(_ids(3)));
        IMDPicks.Game[] memory g = _slip(_ids(4));
        vm.startPrank(ALICE);
        imd.approve(address(picks), 1e18);
        vm.expectRevert(abi.encodeWithSelector(IMDPicks.ReserveTooLow.selector, 4e18, 3e18));
        picks.buy(g);
        vm.stopPrank();
        assertEq(picks.openSlots(), 0, "no slots");
    }

    function test_result_delivery_and_history() public {
        bytes32 id = _buy(ALICE, _slip(_ids(401, 402)));
        bool ok = intake.complete(
            address(picks), abi.encodeCall(IMDPicks.onResult, (id, bytes32(uint256(7)), "ipfs://bafy/result.json"))
        );
        assertTrue(ok, "callback fits in 200k gas");
        IMDPicks.Purchase memory p = picks.purchase(id);
        assertTrue(p.status == IMDPicks.Status.Delivered, "delivered");
        assertEq(uint256(p.resultHash), 7, "hash stored");
        assertEq(picks.liabilities(), 0, "liability released");
        assertEq(picks.purchasesOf(ALICE).length, 1, "history list");
        vm.prank(ALICE);
        vm.expectRevert(IMDPicks.NotRefundable.selector);
        picks.claimRefund(id);
    }

    function test_only_intake_can_call_back() public {
        bytes32 id = _buy(ALICE, _slip(_ids(401)));
        vm.expectRevert(IMDPicks.NotIntake.selector);
        picks.onResult(id, bytes32(0), "x");
        vm.expectRevert(IMDPicks.NotIntake.selector);
        picks.onFailure(id, 2, bytes32("failed"), 0, 0, "");
    }

    function test_failure_refund_full_price() public {
        bytes32 id = _buy(ALICE, _slip(_ids(401, 402, 403)));
        intake.complete(address(picks), abi.encodeCall(IMDPicks.onFailure, (id, 2, bytes32("failed"), 0, 0, "")));
        vm.prank(BOB);
        vm.expectRevert(IMDPicks.NotBuyer.selector);
        picks.claimRefund(id);
        vm.prank(ALICE);
        picks.claimRefund(id);
        assertEq(imd.balanceOf(ALICE), 10e18, "refunded in full");
        vm.prank(ALICE);
        vm.expectRevert(IMDPicks.NotRefundable.selector);
        picks.claimRefund(id);
        _buy(ALICE, _slip(_ids(401, 402, 403))); // may buy the same slip again after a refund
    }

    function test_timeout_refund_and_late_result_ignored() public {
        bytes32 id = _buy(ALICE, _slip(_ids(401)));
        vm.prank(ALICE);
        vm.expectRevert(IMDPicks.NotRefundable.selector);
        picks.claimRefund(id);
        vm.warp(block.timestamp + 14 days + 1);
        vm.prank(ALICE);
        picks.claimRefund(id);
        intake.complete(address(picks), abi.encodeCall(IMDPicks.onResult, (id, bytes32(uint256(1)), "late")));
        assertTrue(picks.purchase(id).status == IMDPicks.Status.Refunded, "stays refunded");
        assertEq(picks.liabilities(), 0, "no double release");
    }

    function test_creator_withdraws_only_surplus() public {
        _buy(ALICE, _slip(_ids(1)));
        vm.expectRevert(IMDPicks.NotCreator.selector);
        picks.withdrawSurplus(1);
        vm.startPrank(CREATOR);
        vm.expectRevert(abi.encodeWithSelector(IMDPicks.ReserveTooLow.selector, 4e18, 3e18));
        picks.withdrawSurplus(3e18);
        picks.withdrawSurplus(2e18);
        vm.stopPrank();
        assertEq(imd.balanceOf(address(picks)), 1e18, "open slip still covered");
    }

    function test_self_exclusion() public {
        IMDPicks.Game[] memory g = _slip(_ids(9));
        vm.prank(ALICE);
        picks.selfExclude(7 days);
        vm.startPrank(ALICE);
        imd.approve(address(picks), 1e18);
        vm.expectRevert();
        picks.buy(g);
        picks.selfExclude(1 days); // cannot shorten
        vm.stopPrank();
        assertEq(picks.excludedUntil(ALICE), block.timestamp + 7 days, "not shortened");
        vm.warp(block.timestamp + 7 days);
        _buy(ALICE, g);
    }

    function test_label_and_league_validation() public {
        IMDPicks.Game[] memory g = new IMDPicks.Game[](1);
        vm.startPrank(ALICE);
        imd.approve(address(picks), 1e18);
        g[0] = IMDPicks.Game(3, 1, 1, 'Quote " breaks JSON');
        vm.expectRevert(IMDPicks.BadLabel.selector);
        picks.buy(g);
        g[0] = IMDPicks.Game(3, 1, 1, "");
        vm.expectRevert(IMDPicks.BadLabel.selector);
        picks.buy(g);
        g[0] = IMDPicks.Game(11, 1, 1, "A at B");
        vm.expectRevert(IMDPicks.UnknownLeague.selector);
        picks.buy(g);
        vm.stopPrank();
    }

    function test_body_is_the_fixed_job_and_fits() public {
        uint64[] memory most = new uint64[](14);
        for (uint64 i; i < 14; i++) most[i] = 401810001 + i;
        IMDPicks.Game[] memory g = _slip(most);
        for (uint256 i; i < 14; i++) {
            g[i].label = "Oklahoma City Thunder at Portland Trail Blazers, a label padded out to the maximum length of 120 chars ok";
            while (bytes(g[i].label).length < 120) g[i].label = string.concat(g[i].label, "x");
        }
        bytes memory b = picks.bodyOf(g);
        assertTrue(b.length > 1500 && b.length < 16384, "largest slip body within intake limit");
        assertTrue(b[0] == "{" && b[b.length - 1] == "}", "json object");
        vm.writeFile("cache/body-14.json", string(b));
        vm.writeFile("cache/body-3.json", string(picks.bodyOf(_slip(_ids(401810001, 401810002, 401810003)))));
    }
}
