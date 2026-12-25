// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Agent, LimitManager, TestToken} from "./Base.sol";

/// Properties that hold for whatever the fuzzer comes up with.
contract FuzzTest is Agent {
    function setUp() public { prepare(); }

    function attempt(LimitManager.Grant memory g, bytes memory signature, bytes32[] memory proof, bytes memory execution) external {
        redeem(g.agent, g, signature, 0, proof, execution);
    }

    function goes(LimitManager.Grant memory g, bytes memory signature, bytes32[] memory proof, bytes memory execution) private returns (bool ok) {
        try this.attempt(g, signature, proof, execution) { ok = true; } catch {}
    }

    function within(uint256 x, uint256 low, uint256 high) private pure returns (uint256) { return low + x % (high - low + 1); }

    /// The limits agree with a model that remembers every payment and adds them up from scratch.
    function testFuzz_limitsAgreeWithASimpleModel(uint256 seed, uint40 period, uint128 limit, uint128 cap, uint128 threshold) public {
        LimitManager.Permission memory p = permission(manager.ANYONE(), uint128(within(limit, 1, 1000e6)), uint40(within(period, 0, 40 days)));
        (p.perPayment, p.approvalAfter) = (uint128(within(cap, 0, 1200e6)), uint128(within(threshold, 0, 1200e6)));
        if (p.period < 1 hours) p.period = 0;
        LimitManager.Grant memory g = grantOf(p);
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
            bool ok = goes(g, signature, new bytes32[](0), payToken(thief, amount));
            require(ok == expected, "the contract and the model disagree");
            if (ok) (when[i], what[i]) = (clock(), amount);
        }
    }

    /// The number is exact: a greedy agent reaches it, and cannot go one unit further.
    function testFuzz_theNumberIsReachedAndNeverPassed(uint128 limit, uint128 cap, uint128 threshold, uint40 period, uint40 horizon, uint40 late, uint128 first) public {
        LimitManager.Permission memory p = permission(manager.ANYONE(), uint128(within(limit, 1, 1000e6)), uint40(within(period, 1 hours, 30 days)));
        p.perPayment = uint128(within(cap, p.limit / 6 + 1, 1000e6));
        p.approvalAfter = uint128(within(threshold, 0, 1000e6));
        p.end = uint40(clock() + within(horizon, 1, 8 * uint256(p.period)));
        LimitManager.Grant memory g = grantOf(p);
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        vm.warp(clock() + within(late, 0, p.end - p.start - 1));
        goes(g, signature, new bytes32[](0), payToken(supplier, within(first, 0, p.limit)));

        uint256 number = manager.maxLoss(g, 0, p.end);
        require(manager.maxLoss(g, 0, type(uint256).max) == number, "it counts days after the end");
        uint256 free = p.approvalAfter < p.limit ? p.approvalAfter : p.limit;
        while (clock() < p.end) {
            (uint128 gone, uint128 window) = manager.spent(address(account), manager.digestOf(g), 0);
            uint256 nowIn = (clock() - p.start) / p.period + 1;
            uint256 left = window == nowIn ? (free > gone ? free - gone : 0) : free;
            while (left > 0) {
                uint256 part = left < p.perPayment ? left : p.perPayment;
                require(goes(g, signature, new bytes32[](0), payToken(thief, part)), "a payment the number counts on was refused");
                left -= part;
            }
            require(!goes(g, signature, new bytes32[](0), payToken(thief, 1)), "one more got through");
            vm.warp(p.start + nowIn * p.period);
        }
        require(!goes(g, signature, new bytes32[](0), payToken(thief, 1)), "it pays after its end");
        require(token.balanceOf(thief) == number, "the number is not exact");
    }

    /// Whatever is changed in what the owner signed, the signature is no longer good.
    function testFuzz_nothingSignedCanBeChanged(uint256 which, uint256 value) public {
        LimitManager.Grant memory g = grantOf(permission(manager.ANYONE(), 10e6, uint40(DAY)));
        bytes32 digest = manager.digestOf(g);
        bytes memory signature = sign(OWNER_KEY, digest);
        bytes32 signed = keccak256(abi.encode(g)); // not the digest, which could have forgotten something
        LimitManager.Permission memory p = g.permissions[0];
        which %= 10;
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
        vm.assume(keccak256(abi.encode(g)) != signed);
        require(!goes(g, signature, new bytes32[](0), payToken(thief, 1)), "a changed grant was accepted");
    }

    function testFuzz_aDamagedSignatureIsRefused(uint256 bit, bytes calldata junk) public {
        LimitManager.Grant memory g = grantOf(permission(manager.ANYONE(), 10e6, 0));
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        signature[(bit % 520) / 8] ^= bytes1(uint8(1 << (bit % 8)));
        require(!goes(g, signature, new bytes32[](0), payToken(thief, 1)));
        require(!goes(g, junk, new bytes32[](0), payToken(thief, 1)));
    }

    /// Only the two plain shapes of a payment get through, and only for what they say.
    function testFuzz_onlyPlainPayments(uint256 place, uint8 change, uint8 more, bytes4 selector) public {
        LimitManager.Grant memory g = grantOf(permission(manager.ANYONE(), type(uint128).max, 0));
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        bytes memory execution = payToken(supplier, 5e6);
        vm.assume(selector != TestToken.transfer.selector && change != 0);
        require(!goes(g, signature, new bytes32[](0), abi.encodePacked(execution, new bytes(uint256(more) + 1))), "a longer one");
        require(!goes(g, signature, new bytes32[](0), abi.encodePacked(address(token), uint256(0), selector, abi.encode(supplier, 5e6))), "another function");
        // One byte changed in the target, the value or the function.
        execution[place % 56] ^= bytes1(change);
        require(!goes(g, signature, new bytes32[](0), execution), "another call");
        require(token.allowance(address(account), supplier) == 0);
    }

    /// Everyone on the list can be paid, and nobody else, whatever proof they bring.
    function testFuzz_onlyTheListIsPaid(uint256 seed, uint256 size, address outsider, bytes32[] calldata forged) public {
        size = within(size, 1, 16);
        bytes32[] memory leaves = new bytes32[](size);
        for (uint256 i; i < size; i++) {
            address listed = address(uint160(uint256(keccak256(abi.encode(seed, i)))));
            vm.assume(listed != outsider);
            leaves[i] = leafOf(listed);
        }
        LimitManager.Grant memory g = grantOf(permission(rootOf(leaves), type(uint128).max, 0));
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        for (uint256 i; i < size; i++) {
            address listed = address(uint160(uint256(keccak256(abi.encode(seed, i)))));
            require(goes(g, signature, proofOf(leaves, i), payToken(listed, 1)), "somebody on the list was refused");
            require(!goes(g, signature, proofOf(leaves, i), payToken(outsider, 1)), "an outsider with somebody else's proof");
        }
        require(!goes(g, signature, forged, payToken(outsider, 1)), "an outsider with a made up proof");
    }

    function testFuzz_onlyTheAgentCanUseIt(address who) public {
        vm.assume(who != agent && who != address(0));
        LimitManager.Grant memory g = grantOf(permission(manager.ANYONE(), 10e6, 0));
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        vm.expectRevert(LimitManager.NotTheAgent.selector);
        this.redeemAs(who, g, signature);
    }

    function redeemAs(address who, LimitManager.Grant memory g, bytes memory signature) external { redeem(who, g, signature, 0, new bytes32[](0), payToken(who, 1)); }

    // A small Merkle tree, built the way the app does it.
    function pair(bytes32 a, bytes32 b) private pure returns (bytes32) { return a < b ? keccak256(abi.encodePacked(a, b)) : keccak256(abi.encodePacked(b, a)); }

    function up(bytes32[] memory layer) private pure returns (bytes32[] memory next) {
        next = new bytes32[]((layer.length + 1) / 2);
        for (uint256 i; i < next.length; i++) next[i] = i * 2 + 1 < layer.length ? pair(layer[i * 2], layer[i * 2 + 1]) : layer[i * 2];
    }

    function rootOf(bytes32[] memory layer) private pure returns (bytes32) {
        while (layer.length > 1) layer = up(layer);
        return layer[0];
    }

    function proofOf(bytes32[] memory layer, uint256 i) private pure returns (bytes32[] memory proof) {
        bytes32[] memory found = new bytes32[](8);
        uint256 n;
        for (; layer.length > 1; layer = up(layer)) {
            if (i ^ 1 < layer.length) found[n++] = layer[i ^ 1];
            i >>= 1;
        }
        proof = new bytes32[](n);
        for (uint256 k; k < n; k++) proof[k] = found[k];
    }
}
