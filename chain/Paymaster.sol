// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.23;

import {BasePaymaster, IEntryPoint, PackedUserOperation} from "@account-abstraction/contracts/core/BasePaymaster.sol";

interface IDemoFactory {
    function isAccount(address account) external view returns (bool);
}

contract DemoPaymaster is BasePaymaster {
    IDemoFactory public immutable factory;

    constructor(IEntryPoint ep, IDemoFactory demoFactory) BasePaymaster(ep) {
        factory = demoFactory;
    }

    function _validatePaymasterUserOp(PackedUserOperation calldata op, bytes32, uint256 maxCost)
        internal view override returns (bytes memory, uint256)
    {
        require(factory.isAccount(op.sender) && maxCost <= 0.05 ether, "Not eligible");
        return ("", 0);
    }
}
