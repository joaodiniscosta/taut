// SPDX-License-Identifier: AGPL-3.0-only
pragma solidity ^0.8.28;

import {Account} from "./Account.sol";
import {LimitManager} from "./LimitManager.sol";
import {TestToken} from "./TestToken.sol";

/// @title Everything a test needs, deployed in one transaction
contract TestRig {
    LimitManager public immutable MANAGER = new LimitManager();
    TestToken public immutable TOKEN = new TestToken();
    Account public immutable ACCOUNT;

    constructor(address owner) {
        ACCOUNT = new Account(owner, address(MANAGER));
    }
}
