# 11. Blockchain and smart contracts

**Why they'll ask:** Asked in Web3 roles and as a curiosity topic elsewhere. Full Q&A with answers: `technical_qa.html#web3`.

| # | Topic | Must-know points | Expected questions |
|---|---|---|---|
| 1 | Blockchain basics | Blocks, hashes, chain, immutability | How does a block link to the previous one? |
| 2 | Consensus | Proof of work, proof of stake | Why does a blockchain need consensus? |
| 3 | Finality and forks | Confirmations, reorgs | What is finality? |
| 4 | Accounts and transactions | EOA vs contract account, nonce | What does a transaction contain? |
| 5 | The EVM and gas | Opcodes, gas limit, fees | Why does computation cost gas? |
| 6 | Smart contract basics | Deployed bytecode, immutability | Why can you not edit a deployed contract? |
| 7 | Solidity data locations | storage, memory, calldata | Which costs most and why? |
| 8 | Functions and visibility | public, external, view, pure | `view` vs `pure`? |
| 9 | Mappings and structs | Key-value, no iteration | How do you iterate a mapping? |
| 10 | Events | Logs for off-chain readers | Why use events over storage? |
| 11 | Errors and modifiers | `require`, `revert`, custom errors | How do modifiers help access control? |
| 12 | Reentrancy | Checks-effects-interactions, guards | Explain the DAO hack and the fix. |
| 13 | Other vulnerabilities | Overflow, `tx.origin`, access control | Name three common smart contract bugs. |
| 14 | Front-running and MEV | Mempool visibility, commit-reveal | How do you reduce front-running? |
| 15 | Upgradeable contracts | Proxy, `delegatecall`, storage layout | What can go wrong with proxies? |
| 16 | Token standards | ERC-20, ERC-721, ERC-1155 | Fungible vs non-fungible? |
| 17 | Oracles and randomness | Chainlink, off-chain data | Why can a contract not call an API? |
| 18 | DAOs and voting | Governance, Sybil resistance, quorum | How do you prevent double voting? |
| 19 | dApp frontend | ethers.js, wallets, ABI, providers vs signers | How does a UI send a transaction? |
| 20 | Tooling and testing | Hardhat, Foundry, testnets, Etherscan | How do you test and deploy a contract? |
