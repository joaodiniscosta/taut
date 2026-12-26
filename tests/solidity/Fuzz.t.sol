// SPDX-License-Identifier: AGPL-3.0-only
pragma solidity ^0.8.28;

import {Agent, LimitManager, TestToken} from "./Base.sol";

/// Properties that hold for whatever the fuzzer comes up with.
contract FuzzTest is Agent {
    function setUp() public { prepare(); }

    function attempt(LimitManager.Policy memory g, bytes memory signature, address[] memory list, bytes memory execution) external {
        redeem(g.agent, g, signature, 0, list, execution);
    }

    function goes(LimitManager.Policy memory g, bytes memory signature, address[] memory list, bytes memory execution) private returns (bool ok) {
        try this.attempt(g, signature, list, execution) { ok = true; } catch {}
    }

    function within(uint256 x, uint256 low, uint256 high) private pure returns (uint256) { return low + x % (high - low + 1); }

    /// The limits agree with a model that remembers every payment and adds them up from scratch.
    function testFuzz_limitsAgreeWithASimpleModel(uint256 seed, uint40 period, uint128 limit, uint128 cap, uint128 threshold) public {
        LimitManager.Permission memory p = permission(ANYONE, uint128(within(limit, 1, 1000e6)), uint40(within(period, 0, 40 days)));
        (p.perPayment, p.approvalAfter) = (uint128(within(cap, 0, 1200e6)), uint128(within(threshold, 0, 1200e6)));
        if (p.period < 1 hours) p.period = 0;
        LimitManager.Policy memory g = grantOf(p);
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        uint256[] memory when = new uint256[](24);
        uint256[] memory what = new uint256[](24);
        for (uint256 i; i < 24; i++) {
            seed = uint256(keccak256(abi.encode(seed)));
            vm.warp(clock() + (seed % 3 == 0 ? (seed >> 8) % 30 days : (seed >> 8) % 2 hours));
            uint256 amount = (seed >> 64) % (uint256(p.limit) * 5 / 4 + 2);
            uint256 before;
            for (uint256 k; k < i; k++) if (what[k] == 0) continue; else if (p.period == 0 || (when[k] - p.start) / p.period == (clock() - p.start) / p.period) before += what[k];
            bool expected = amount > 0 && amount <= p.perPayment && before + amount <= p.limit && before + amount <= p.approvalAfter;
            bool ok = goes(g, signature, new address[](0), payToken(thief, amount));
            require(ok == expected, "the contract and the model disagree");
            if (ok) (when[i], what[i]) = (clock(), amount);
        }
    }

    /// The number is exact: a greedy agent reaches it, and cannot go one unit further.
    function testFuzz_theNumberIsReachedAndNeverPassed(uint128 limit, uint128 cap, uint128 threshold, uint40 period, uint40 horizon, uint40 late, uint128 first) public {
        LimitManager.Permission memory p = permission(ANYONE, uint128(within(limit, 1, 1000e6)), uint40(within(period, 1 hours, 30 days)));
        p.perPayment = uint128(within(cap, p.limit / 6 + 1, 1000e6));
        p.approvalAfter = uint128(within(threshold, 0, 1000e6));
        p.end = uint40(clock() + within(horizon, 1, 8 * uint256(p.period)));
        LimitManager.Policy memory g = grantOf(p);
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        vm.warp(clock() + within(late, 0, p.end - p.start - 1));
        goes(g, signature, new address[](0), payToken(supplier, within(first, 0, p.limit)));

        uint256 number = manager.maxLoss(g, 0, p.end);
        require(manager.maxLoss(g, 0, type(uint256).max) == number, "it counts days after the end");
        uint256 free = p.approvalAfter < p.limit ? p.approvalAfter : p.limit;
        while (clock() < p.end) {
            (uint128 gone, uint128 window) = manager.spent(address(account), manager.digestOf(g), 0);
            uint256 nowIn = (clock() - p.start) / p.period + 1;
            uint256 left = window == nowIn ? (free > gone ? free - gone : 0) : free;
            while (left > 0) {
                uint256 part = left < p.perPayment ? left : p.perPayment;
                require(goes(g, signature, new address[](0), payToken(thief, part)), "a payment the number counts on was refused");
                left -= part;
            }
            require(!goes(g, signature, new address[](0), payToken(thief, 1)), "one more got through");
            vm.warp(p.start + nowIn * p.period);
        }
        require(!goes(g, signature, new address[](0), payToken(thief, 1)), "it pays after its end");
        require(token.balanceOf(thief) == number, "the number is not exact");
    }

    /// Whatever is changed in what the owner signed, the signature is no longer good.
    function testFuzz_nothingSignedCanBeChanged(uint256 which, uint256 value) public {
        LimitManager.Policy memory g = grantOf(permission(ANYONE, 10e6, uint40(DAY)));
        bytes32 digest = manager.digestOf(g);
        bytes memory signature = sign(OWNER_KEY, digest);
        bytes32 signed = keccak256(abi.encode(g)); // not the digest, which could have forgotten something
        LimitManager.Permission memory p = g.permissions[0];
        which %= 12;
        if (which == 0) p.token = address(uint160(value));
        if (which == 1) p.payees = bytes32(value);
        if (which == 2) p.limit = uint128(value);
        if (which == 3) p.perPayment = uint128(value);
        if (which == 4) p.approvalAfter = uint128(value);
        if (which == 5) p.period = uint40(value);
        if (which == 6) p.start = uint40(value % clock());
        if (which == 7) p.end = uint40(within(value, clock() + 1, type(uint40).max));
        if (which == 8) g.salt = value;
        if (which == 9) g.agent = address(uint160(value));
        if (which == 10) g.guardian = address(uint160(value));
        if (which == 11) p.anyone = false;
        vm.assume(keccak256(abi.encode(g)) != signed);
        require(!goes(g, signature, new address[](0), payToken(thief, 1)), "a changed grant was accepted");
    }

    function testFuzz_aDamagedSignatureIsRefused(uint256 bit, bytes calldata junk) public {
        LimitManager.Policy memory g = grantOf(permission(ANYONE, 10e6, 0));
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        require(!goes(g, abi.encodePacked(signature, junk, uint8(0)), new address[](0), payToken(thief, 1)), "a longer one");
        signature[(bit % 520) / 8] ^= bytes1(uint8(1 << (bit % 8)));
        require(!goes(g, signature, new address[](0), payToken(thief, 1)));
        require(!goes(g, junk, new address[](0), payToken(thief, 1)));
    }

    /// Only the two plain shapes of a payment get through, and only for what they say.
    function testFuzz_onlyPlainPayments(uint256 place, uint8 change, uint8 more, bytes4 selector) public {
        LimitManager.Policy memory g = grantOf(permission(ANYONE, type(uint128).max, 0));
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        bytes memory execution = payToken(supplier, 5e6);
        vm.assume(selector != TestToken.transfer.selector && change != 0);
        require(!goes(g, signature, new address[](0), abi.encodePacked(execution, new bytes(uint256(more) + 1))), "a longer one");
        require(!goes(g, signature, new address[](0), abi.encodePacked(address(token), uint256(0), selector, abi.encode(supplier, 5e6))), "another function");
        // One byte changed in the target, the value or the function.
        execution[place % 56] ^= bytes1(change);
        require(!goes(g, signature, new address[](0), execution), "another call");
        require(token.allowance(address(account), supplier) == 0);
    }

    /// Everyone on the list can be paid, and nobody else, whatever list they bring.
    function testFuzz_onlyTheListIsPaid(uint256 seed, uint256 size, address outsider, address[] calldata forged) public {
        address[] memory list = new address[](within(size, 1, 16));
        for (uint256 i; i < list.length; i++) {
            list[i] = address(uint160(uint256(keccak256(abi.encode(seed, i)))));
            vm.assume(list[i] != outsider);
        }
        LimitManager.Permission memory p = permission(supplier, type(uint128).max, 0);
        p.payees = hashOf(list);
        LimitManager.Policy memory g = grantOf(p);
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        for (uint256 i; i < list.length; i++) require(goes(g, signature, list, payToken(list[i], 1)), "somebody on the list was refused");
        require(!goes(g, signature, list, payToken(outsider, 1)), "an outsider with the list");
        require(!goes(g, signature, forged, payToken(outsider, 1)), "an outsider with a list of their own");
        address real = list[seed % list.length];
        list[seed % list.length] = outsider;
        require(!goes(g, signature, list, payToken(outsider, 1)), "an outsider written over a name");
        require(!goes(g, signature, list, payToken(real, 1)), "a list that was not signed");
    }

    /// An order is good for exactly what it says.
    function testFuzz_nothingInAnOrderCanBeChanged(uint256 which, uint256 value, uint128 amount) public {
        LimitManager.Policy memory g = grantOf(permission(ANYONE, type(uint128).max, 0));
        bytes32 digest = manager.digestOf(g);
        bytes memory signature = sign(OWNER_KEY, digest);
        amount = uint128(within(amount, 1, 1000e6));
        (address redeemer, uint256 until, uint256 nonce, address payee, uint256 pays) = (address(0), clock() + 60, 7, supplier, amount);
        bytes memory order = orderOf(AGENT_KEY, digest, 0, payee, pays, redeemer, until, nonce);
        (,,, bytes memory signed) = abi.decode(order, (address, uint256, uint256, bytes));
        which %= 5;
        if (which == 0) { vm.assume(value != until && value > clock()); until = value; }
        if (which == 1) { vm.assume(value != nonce); nonce = value; }
        if (which == 2) { payee = address(uint160(value)); vm.assume(payee != supplier && payee != address(0)); }
        if (which == 3) { pays = within(value, 1, 1000e6); vm.assume(pays != amount); }
        if (which == 4) redeemer = thief;
        require(!brought(g, signature, payToken(payee, pays), abi.encode(redeemer, until, nonce, signed)), "a changed order was paid");
        require(brought(g, signature, payToken(supplier, amount), order), "the order itself was refused");
        require(!brought(g, signature, payToken(supplier, amount), order), "it was paid twice");
    }

    function bring(LimitManager.Policy memory g, bytes memory signature, bytes memory execution, bytes memory order) external { redeem(thief, g, signature, 0, new address[](0), execution, order); }
    function brought(LimitManager.Policy memory g, bytes memory signature, bytes memory execution, bytes memory order) private returns (bool ok) { try this.bring(g, signature, execution, order) { ok = true; } catch {} }

    /// Whatever anybody signs or sends, only the guardian and the owner stop a policy.
    function testFuzz_onlyTheGuardianAndTheOwnerStop(uint256 key, address who, bytes calldata junk) public {
        key = within(key, 1, type(uint128).max);
        LimitManager.Policy memory g = grantOf(permission(ANYONE, 10e6, 0));
        g.guardian = guardian;
        bytes32 digest = manager.digestOf(g);
        vm.assume(key != GUARDIAN_KEY && key != OWNER_KEY && who != guardian);
        bytes memory by = stopOf(key, digest);
        vm.prank(who);
        try manager.stop(g, by) { revert("somebody else stopped it"); } catch {}
        vm.prank(who);
        try manager.stop(g, junk) { revert("junk stopped it"); } catch {}
        require(!manager.stopped(address(account), digest));
    }

    function testFuzz_onlyTheAgentCanUseIt(address who) public {
        vm.assume(who != agent && who != address(0));
        LimitManager.Policy memory g = grantOf(permission(ANYONE, 10e6, 0));
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        vm.expectRevert(LimitManager.NotTheAgent.selector);
        this.redeemAs(who, g, signature);
    }

    function redeemAs(address who, LimitManager.Policy memory g, bytes memory signature) external { redeem(who, g, signature, 0, new address[](0), payToken(who, 1)); }
}
