// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Account, Agent, LimitManager, TestToken} from "./Base.sol";
import {TestNetworksOnly} from "../../contracts/TestNetworksOnly.sol";
import {TestRig} from "../../contracts/TestRig.sol";

/// Every finding of the review, as an attack that no longer works, and the
/// attacks that never did. The numbers are those of docs/security-review.md.
contract AuditTest is Agent {
    function setUp() public { prepare(); }

    // Findings, now fixed ----------------------------------------------------

    /// T-01. An address that used another EIP-7702 wallet has something else in slot 0.
    function test_T01_leftoversInStorageDoNotOwnTheAccount() public {
        address me = address(0x7702);
        vm.etch(me, address(account).code);
        for (uint256 i; i < 8; i++) vm.store(me, bytes32(i), bytes32(uint256(uint160(thief))));
        require(Account(payable(me)).owner() == me);
        vm.prank(thief);
        vm.expectRevert(Account.NotAllowed.selector);
        Account(payable(me)).execute(address(token), 0, "");
    }

    /// T-02. An empty list of payees used to mean anyone.
    function test_T02_anEmptyListPaysNobody() public {
        LimitManager.Grant memory g = grantOf(permission(bytes32(0), 10e6, 0));
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        vm.expectRevert(abi.encodeWithSelector(LimitManager.PayeeNotAllowed.selector, thief));
        this.attempt(g, signature, payToken(thief, 1e6));
    }

    /// T-03. An approval nobody used was good for ever.
    function test_T03_anApprovalRunsOut() public {
        LimitManager.Permission memory p = permission(leafOf(supplier), 100e6, uint40(DAY));
        p.approvalAfter = 10e6;
        LimitManager.Grant memory g = grantOf(p);
        bytes32 digest = manager.digestOf(g);
        asOwner(abi.encodeCall(LimitManager.approve, (digest, 0, supplier, 90e6, clock() + 15 minutes)));
        vm.warp(clock() + 15 minutes);
        vm.expectRevert(abi.encodeWithSelector(LimitManager.ApprovalRequired.selector, 90e6, 10e6));
        this.attempt(g, sign(OWNER_KEY, digest), payToken(supplier, 90e6));
    }

    /// And one that is used is gone.
    function test_T03_anApprovalWorksOnce() public {
        LimitManager.Permission memory p = permission(leafOf(supplier), 1000e6, uint40(DAY));
        p.approvalAfter = 0;
        LimitManager.Grant memory g = grantOf(p);
        bytes32 digest = manager.digestOf(g);
        asOwner(abi.encodeCall(LimitManager.approve, (digest, 0, supplier, 90e6, clock() + 15 minutes)));
        pay(g, supplier, 90e6);
        vm.expectRevert(abi.encodeWithSelector(LimitManager.ApprovalRequired.selector, 90e6, 0));
        this.attempt(g, sign(OWNER_KEY, digest), payToken(supplier, 90e6));
    }

    /// T-04. There was no way to end a policy without knowing its digest.
    function test_T04_revokeAllEndsPoliciesNobodyRemembers() public {
        LimitManager.Grant memory g = grantOf(permission(manager.ANYONE(), 10e6, uint40(DAY)));
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        asOwner(abi.encodeCall(LimitManager.revokeAll, ()));
        require(manager.maxLoss(g, 0, type(uint40).max) == 0);
        vm.expectRevert(LimitManager.PolicyRevoked.selector);
        this.attempt(g, signature, payToken(thief, 1e6));
        g.epoch = 1; // a new epoch needs a new signature
        vm.expectRevert(LimitManager.NotSigned.selector);
        this.attempt(g, signature, payToken(thief, 1e6));
    }

    /// T-07. Transfers of nothing could fill the history with lookalike addresses.
    function test_T07_nothingCannotBePaid() public {
        LimitManager.Grant memory g = grantOf(permission(manager.ANYONE(), 10e6, 0));
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        vm.expectRevert(LimitManager.NothingToPay.selector);
        this.attempt(g, signature, payToken(thief, 0));
        g.permissions[0].token = address(0);
        signature = sign(OWNER_KEY, manager.digestOf(g));
        vm.expectRevert(LimitManager.NothingToPay.selector);
        this.attempt(g, signature, abi.encodePacked(thief, uint256(0)));
    }

    /// T-08. Nothing kept these contracts away from real money.
    function test_T08_onlyTestNetworks() public {
        uint256[7] memory real = [uint256(1), 10, 56, 137, 8453, 42161, 59144];
        for (uint256 i; i < real.length; i++) {
            vm.chainId(real[i]);
            vm.expectRevert(abi.encodeWithSelector(TestNetworksOnly.NotATestNetwork.selector, real[i]));
            new LimitManager();
            vm.expectRevert();
            new TestRig(owner);
        }
        vm.chainId(11155111);
        new TestRig(owner);
    }

    // Attacks that never worked ------------------------------------------------

    function test_reentrancyDoesNotOpenTheLimitTwice() public {
        Reentrant payee = new Reentrant(manager);
        LimitManager.Permission memory p = permission(manager.ANYONE(), 1 ether, uint40(DAY));
        (p.token, p.perPayment) = (address(0), 0.5 ether);
        LimitManager.Grant memory g = grantOf(p);
        g.agent = address(payee); // the worst case: the payee is the agent
        bytes[] memory contexts = new bytes[](1);
        contexts[0] = abi.encode(g, sign(OWNER_KEY, manager.digestOf(g)), uint256(0), new bytes32[](0));
        payee.attack(contexts);
        require(address(payee).balance == 1 ether, "took more, or less, than its limit");
        require(payee.refused() > 0, "never got to try a third time");
    }

    function test_aFakeAccountOnlyHurtsItself() public {
        FakeAccount fake = new FakeAccount();
        LimitManager.Grant memory g = grantOf(permission(manager.ANYONE(), type(uint128).max, 0));
        g.account = address(fake);
        uint256 before = token.balanceOf(address(account));
        redeem(agent, g, new bytes(65), 0, new bytes32[](0), payToken(thief, 1e6)); // it says yes to everything
        require(token.balanceOf(address(account)) == before && token.balanceOf(thief) == 0);
    }

    function test_aTokenThatSaysNoChangesNothing() public {
        BadToken bad = new BadToken();
        LimitManager.Permission memory p = permission(manager.ANYONE(), 10e6, 0);
        p.token = address(bad);
        LimitManager.Grant memory g = grantOf(p);
        bytes memory execution = abi.encodePacked(address(bad), uint256(0), abi.encodeCall(TestToken.transfer, (thief, 10e6)));
        bytes32 digest = manager.digestOf(g);
        vm.expectRevert(LimitManager.PaymentFailed.selector);
        this.attempt(g, sign(OWNER_KEY, digest), execution);
        (uint128 amount,) = manager.spent(address(account), digest, 0);
        require(amount == 0);
    }

    function test_aTokenThatIsNotThereIsAFailure() public {
        LimitManager.Permission memory p = permission(manager.ANYONE(), 10e6, 0);
        p.token = address(0xDEAD);
        LimitManager.Grant memory g = grantOf(p);
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        vm.expectRevert(LimitManager.PaymentFailed.selector);
        this.attempt(g, signature, abi.encodePacked(address(0xDEAD), uint256(0), abi.encodeCall(TestToken.transfer, (thief, 1))));
    }

    function test_aSignatureIsGoodInOnePlaceOnly() public {
        LimitManager.Grant memory g = grantOf(permission(manager.ANYONE(), 10e6, 0));
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        // Another account of the same owner.
        LimitManager.Grant memory other = g;
        other.account = address(new Account(owner, address(manager)));
        vm.expectRevert(LimitManager.NotSigned.selector);
        this.attempt(other, signature, payToken(thief, 1e6));
        g.account = address(account);
        // Another chain.
        vm.chainId(84532);
        vm.expectRevert(LimitManager.NotSigned.selector);
        this.attempt(g, signature, payToken(thief, 1e6));
        // Anybody but the limit manager who asks.
        vm.chainId(31337);
        require(account.isValidSignature(manager.digestOf(g), signature) == 0xffffffff);
    }

    function test_theOtherHalfOfTheCurveIsRefused() public {
        LimitManager.Grant memory g = grantOf(permission(manager.ANYONE(), 10e6, 0));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(OWNER_KEY, manager.digestOf(g));
        bytes32 flipped = bytes32(0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141 - uint256(s));
        vm.expectRevert(LimitManager.NotSigned.selector);
        this.attempt(g, abi.encodePacked(r, flipped, v == 27 ? uint8(28) : uint8(27)), payToken(thief, 1e6));
    }

    function test_aBranchOfTheTreeIsNotAPayee() public {
        bytes32 a = leafOf(supplier);
        bytes32 b = leafOf(address(0x5012));
        bytes32 root = a < b ? keccak256(abi.encodePacked(a, b)) : keccak256(abi.encodePacked(b, a));
        LimitManager.Grant memory g = grantOf(permission(root, 10e6, 0));
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        vm.expectRevert(abi.encodeWithSelector(LimitManager.PayeeNotAllowed.selector, address(uint160(uint256(root)))));
        this.attempt(g, signature, payToken(address(uint160(uint256(root))), 1e6));
    }

    function test_aHugeAnswerCostsTheAgentNotTheAccount() public {
        Bomb bomb = new Bomb();
        LimitManager.Permission memory p = permission(manager.ANYONE(), 1 ether, 0);
        p.token = address(0);
        LimitManager.Grant memory g = grantOf(p);
        uint256 before = address(account).balance;
        redeem(agent, g, sign(OWNER_KEY, manager.digestOf(g)), 0, new bytes32[](0), abi.encodePacked(address(bomb), uint256(1)));
        require(before - address(account).balance == 1);
    }

    // What a payment can look like ------------------------------------------------

    /// The obvious way around a limit: do not pay, ask for the right to take it later.
    function test_theAgentCannotApproveAnybody() public {
        LimitManager.Grant memory g = grantOf(permission(manager.ANYONE(), 10e6, 0));
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        bytes[4] memory calls = [
            abi.encodePacked(address(token), uint256(0), abi.encodeCall(TestToken.approve, (thief, 5e6))),
            abi.encodePacked(address(token), uint256(0), abi.encodeCall(TestToken.transferFrom, (address(account), thief, 5e6))),
            abi.encodePacked(address(token), uint256(1), abi.encodeCall(TestToken.transfer, (thief, 5e6))),
            abi.encodePacked(address(token), uint256(0), abi.encodeCall(TestToken.transfer, (thief, 5e6)), uint8(0))
        ];
        for (uint256 i; i < calls.length; i++) {
            vm.expectRevert(LimitManager.UnsupportedCall.selector);
            this.attempt(g, signature, calls[i]);
        }
        vm.expectRevert(LimitManager.WrongToken.selector); // not even the account or the manager
        this.attempt(g, signature, abi.encodePacked(address(account), uint256(0), abi.encodeCall(TestToken.transfer, (thief, 5e6))));
        g.permissions[0].token = address(0);
        signature = sign(OWNER_KEY, manager.digestOf(g));
        vm.expectRevert(LimitManager.UnsupportedCall.selector); // ether, with a message to a contract
        this.attempt(g, signature, abi.encodePacked(address(token), uint256(5), abi.encodeCall(TestToken.approve, (thief, 5e6))));
    }

    function test_onlyTheSimplestMode() public {
        LimitManager.Grant memory g = grantOf(permission(manager.ANYONE(), 10e6, 0));
        bytes[] memory contexts = new bytes[](1);
        contexts[0] = abi.encode(g, sign(OWNER_KEY, manager.digestOf(g)), uint256(0), new bytes32[](0));
        bytes[] memory executions = new bytes[](1);
        executions[0] = payToken(thief, 1);
        bytes32[] memory modes = new bytes32[](1);
        modes[0] = bytes32(uint256(1) << 248); // a batch
        vm.prank(agent);
        vm.expectRevert(LimitManager.UnsupportedCall.selector);
        manager.redeemDelegations(contexts, modes, executions);
        vm.prank(agent);
        vm.expectRevert(LimitManager.UnsupportedCall.selector);
        manager.redeemDelegations(contexts, modes, new bytes[](0));
    }

    function test_onlyBetweenItsDates() public {
        LimitManager.Permission memory p = permission(manager.ANYONE(), 10e6, 0);
        (p.start, p.end) = (uint40(clock() + 100), uint40(clock() + 200));
        LimitManager.Grant memory g = grantOf(p);
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        vm.warp(p.start - 1);
        vm.expectRevert(LimitManager.OutsideDates.selector);
        this.attempt(g, signature, payToken(thief, 1));
        vm.warp(p.start);
        this.attempt(g, signature, payToken(thief, 1));
        vm.warp(p.end - 1);
        this.attempt(g, signature, payToken(thief, 1));
        vm.warp(p.end);
        vm.expectRevert(LimitManager.OutsideDates.selector);
        this.attempt(g, signature, payToken(thief, 1));
    }

    /// Revocations are one bit each: a permission past the last bit could never be revoked.
    function test_noMorePermissionsThanCanBeRevoked() public {
        LimitManager.Grant memory g = grantOf(permission(manager.ANYONE(), 10e6, 0));
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        vm.expectRevert(LimitManager.NoSuchPermission.selector);
        this.attemptAt(g, signature, 1);
        LimitManager.Permission memory p = g.permissions[0];
        g.permissions = new LimitManager.Permission[](manager.MAX_PERMISSIONS() + 1);
        for (uint256 i; i < g.permissions.length; i++) g.permissions[i] = p;
        signature = sign(OWNER_KEY, manager.digestOf(g));
        vm.expectRevert(LimitManager.NoSuchPermission.selector);
        this.attemptAt(g, signature, 0);
    }

    function test_etherThatIsNotAcceptedIsNotSpent() public {
        LimitManager.Permission memory p = permission(manager.ANYONE(), 1 ether, 0);
        p.token = address(0);
        LimitManager.Grant memory g = grantOf(p);
        bytes32 digest = manager.digestOf(g);
        vm.expectRevert();
        this.attempt(g, sign(OWNER_KEY, digest), abi.encodePacked(address(token), uint256(1))); // it takes no ether
        (uint128 amount,) = manager.spent(address(account), digest, 0);
        require(amount == 0);
    }

    /// Two policies with the same terms are two policies, and so are those of two managers.
    function test_everyPolicyHasItsOwnDigest() public {
        LimitManager.Grant memory g = grantOf(permission(manager.ANYONE(), 10e6, 0));
        bytes32 digest = manager.digestOf(g);
        require(new LimitManager().digestOf(g) != digest);
        g.salt = 2;
        require(manager.digestOf(g) != digest);
    }

    function attemptAt(LimitManager.Grant memory g, bytes memory signature, uint256 index) external {
        redeem(g.agent, g, signature, index, new bytes32[](0), payToken(thief, 1));
    }

    /// So that a revert can be expected of a whole redemption.
    function attempt(LimitManager.Grant memory g, bytes memory signature, bytes memory execution) external {
        redeem(g.agent, g, signature, 0, new bytes32[](0), execution);
    }
}

contract Reentrant {
    LimitManager private immutable MANAGER;
    bytes[] private contexts;
    uint256 public refused;

    constructor(LimitManager manager) { MANAGER = manager; }

    function attack(bytes[] calldata c) external { contexts = c; again(); }

    function again() private {
        bytes[] memory executions = new bytes[](1);
        executions[0] = abi.encodePacked(address(this), uint256(0.5 ether));
        try MANAGER.redeemDelegations(contexts, new bytes32[](1), executions) {} catch { refused++; }
    }

    receive() external payable { again(); }
}

contract FakeAccount {
    function isValidSignature(bytes32, bytes calldata) external pure returns (bytes4) { return this.isValidSignature.selector; }
    function executeFromExecutor(bytes32, bytes calldata) external pure returns (bytes[] memory out) { out = new bytes[](1); out[0] = abi.encode(true); }
}

contract BadToken { function transfer(address, uint256) external pure returns (bool) { return false; } }

contract Bomb { receive() external payable { assembly { return(0, 200000) } } }
