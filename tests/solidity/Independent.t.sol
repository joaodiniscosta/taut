// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Account, Agent, LimitManager, TestToken} from "./Base.sol";

/// Independent review of December 2026. Each `test_I…` failed on commit 963dcec
/// and passes with its correction. The rest are attacks that did not work.
contract IndependentTest is Agent {
    function setUp() public { prepare(); }

    function attempt(LimitManager.Policy memory g, bytes memory signature, bytes memory execution, bytes memory order) external { redeem(g.agent, g, signature, 0, listOf(g, 0), execution, order); }
    function goes(LimitManager.Policy memory g, bytes memory signature, bytes memory execution) private returns (bool ok) { try this.attempt(g, signature, execution, "") { ok = true; } catch {} }
    function deployAccount() external returns (Account) { return new Account(owner, address(manager)); }

    /// I-01. "Ends every policy the account ever signed", except one signed for the epoch that comes next.
    /// A node that lies about the epoch gets the owner to sign it; revoking everything is what starts it.
    function test_I01_revokeAllDoesNotStartAPolicySignedForLater() public {
        LimitManager.Policy memory g = grantOf(permission(ANYONE, 10e6, uint40(DAY)));
        for (uint256 ahead = 1; ahead < 4; ahead++) {
            g.epoch = manager.epochs(address(account)) + ahead;
            bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
            require(!goes(g, signature, payToken(thief, 1e6)), "it is not good yet");
            for (uint256 i; i < ahead; i++) asOwner(abi.encodeCall(LimitManager.revokeAll, ()));
            require(manager.maxLoss(g, 0, type(uint40).max) == 0, "revoking everything made the number go up");
            require(!goes(g, signature, payToken(thief, 1e6)), "revoking everything started a policy");
        }
    }

    /// I-08. The manager refuses networks where money is real. The contract that holds the money did not.
    function test_I08_theAccountRefusesRealNetworks() public {
        uint256[7] memory real = [uint256(1), 10, 56, 137, 8453, 42161, 59144];
        for (uint256 i; i < real.length; i++) {
            vm.chainId(real[i]);
            try this.deployAccount() { revert("an account was deployed where money is real"); } catch Error(string memory why) { revert(why); } catch {}
        }
        vm.chainId(84532);
        this.deployAccount();
    }

    // Attacks that did not work --------------------------------------------------

    /// Ten small payments in one batch, the last one over the limit: none of them happens.
    function test_aBatchDoesNotGetAroundTheLimit() public {
        LimitManager.Policy memory g = grantOf(permission(ANYONE, 9e6, uint40(DAY)));
        bytes[] memory contexts = new bytes[](10);
        bytes[] memory executions = new bytes[](10);
        for (uint256 i; i < 10; i++) (contexts[i], executions[i]) = (abi.encode(g, sign(OWNER_KEY, manager.digestOf(g)), 0, new address[](0), bytes("")), payToken(thief, 1e6));
        vm.expectRevert(abi.encodeWithSelector(LimitManager.AbovePeriodLimit.selector, 1e6, 0));
        vm.prank(agent);
        manager.redeemDelegations(contexts, new bytes32[](10), executions);
        require(token.balanceOf(thief) == 0);
    }

    /// A limit spent just before a period ends and another just after: two limits, which is what the number says.
    function test_theEdgeOfAPeriodIsInTheNumber() public {
        LimitManager.Policy memory g = grantOf(permission(ANYONE, 10e6, uint40(DAY)));
        uint256 start = clock();
        vm.warp(start + DAY - 1);
        uint256 number = manager.maxLoss(g, 0, start + DAY + 1);
        pay(g, thief, 10e6);
        vm.warp(start + DAY);
        pay(g, thief, 10e6);
        require(token.balanceOf(thief) == 20e6 && number == 20e6);
    }

    /// Another token, permits and approvals of the token, and functions of the manager and the account.
    function test_nothingButTransferOnTheTokenOfThePermission() public {
        LimitManager.Policy memory g = grantOf(permission(ANYONE, type(uint128).max, 0));
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        TestToken other = new TestToken();
        other.mint(address(account), 5e6);
        require(!goes(g, signature, abi.encodePacked(address(other), uint256(0), abi.encodeCall(TestToken.transfer, (thief, 1)))), "another token");
        require(!goes(g, signature, abi.encodePacked(address(token), uint256(0), abi.encodeCall(TestToken.approve, (thief, 1)))), "approve");
        require(!goes(g, signature, abi.encodePacked(address(token), uint256(0), abi.encodeWithSignature("increaseAllowance(address,uint256)", thief, 1))), "increaseAllowance");
        require(!goes(g, signature, abi.encodePacked(address(token), uint256(0), abi.encodeWithSignature("permit(address,address,uint256,uint256,uint8,bytes32,bytes32)", account, thief, 1, 1, 0, 0, 0))), "permit");
        require(!goes(g, signature, abi.encodePacked(address(token), uint256(0), abi.encodeCall(TestToken.transferFrom, (address(account), thief, 1)))), "transferFrom");
        require(!goes(g, signature, abi.encodePacked(address(manager), uint256(0), abi.encodeCall(LimitManager.revokeAll, ()))), "the manager");
        require(!goes(g, signature, abi.encodePacked(address(account), uint256(0), abi.encodeCall(Account.execute, (thief, 1, "")))), "the account");
        require(other.balanceOf(thief) == 0 && token.balanceOf(thief) == 0);
    }

    /// An order that waits somewhere is worth nothing once the owner has revoked, one way or the other.
    function test_anOrderSignedBeforeDoesNotOutliveARevocation() public {
        LimitManager.Policy memory g = grantOf(permission(ANYONE, 10e6, 0));
        bytes32 digest = manager.digestOf(g);
        bytes memory signature = sign(OWNER_KEY, digest);
        bytes memory order = orderOf(AGENT_KEY, digest, 0, thief, 1e6, address(0), type(uint256).max, 1);
        asOwner(abi.encodeCall(LimitManager.revoke, (digest, 1)));
        vm.expectRevert(LimitManager.PermissionRevoked.selector);
        this.attempt(g, signature, payToken(thief, 1e6), order);
        asOwner(abi.encodeCall(LimitManager.restore, (digest, 1)));
        asOwner(abi.encodeCall(LimitManager.revokeAll, ()));
        vm.expectRevert(LimitManager.PolicyRevoked.selector);
        this.attempt(g, signature, payToken(thief, 1e6), order);
    }

    /// A token that keeps a part, one that answers nothing, and one that answers something else.
    function test_unusualTokens() public {
        Odd odd = new Odd();
        LimitManager.Permission memory p = permission(ANYONE, 10e6, 0);
        p.token = address(odd);
        LimitManager.Policy memory g = grantOf(p);
        bytes memory signature = sign(OWNER_KEY, manager.digestOf(g));
        bytes memory execution = abi.encodePacked(address(odd), uint256(0), abi.encodeCall(TestToken.transfer, (thief, 4e6)));
        odd.answer(0);
        require(goes(g, signature, execution), "no answer, as USDT");
        odd.answer(2);
        require(!goes(g, signature, execution), "an answer that is not yes or no");
        odd.answer(1);
        require(goes(g, signature, execution));
        (uint128 gone,) = manager.spent(address(account), manager.digestOf(g), 0);
        require(gone == 8e6, "what was asked counts, whatever arrives");
        require(!goes(g, signature, execution), "over the limit");
    }

    /// The number of the contract against one worked out payment by payment, for a permission that starts later.
    function testFuzz_theNumberOfAPermissionThatStartsLater(uint40 wait, uint40 period, uint40 length, uint40 horizon) public view {
        LimitManager.Permission memory p = permission(ANYONE, 7, uint40(1 + period % 30 days));
        p.start += uint40(wait % 60 days);
        p.end = p.start + uint40(1 + length % 60 days);
        uint256 until = clock() + horizon % 200 days;
        uint256 last = until < p.end ? until : p.end;
        uint256 expected = last <= p.start ? 0 : uint256(7) * ((last - p.start + p.period - 1) / p.period);
        require(manager.maxLoss(grantOf(p), 0, until) == expected, "another number");
    }
}

contract Odd {
    uint256 private kind;
    function answer(uint256 k) external { kind = k; }
    function transfer(address, uint256) external view { uint256 k = kind; assembly { if iszero(k) { return(0, 0) } mstore(0, k) return(0, 32) } }
}
