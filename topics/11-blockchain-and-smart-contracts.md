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

## Answers

### 1. Blockchain basics
**Q: How does a block link to the previous one?**
Each block header contains the hash of the previous block's header, so changing any earlier block changes its hash and breaks every later link. That makes history tamper-evident. A block holds a batch of transactions, usually summarised by a Merkle root.

### 2. Consensus
**Q: Why does a blockchain need consensus?**
There is no central authority, so thousands of nodes must agree on one ordering of transactions and prevent double spending. Proof of work makes proposing blocks costly with computation; proof of stake makes validators lock up funds that can be slashed for misbehaviour.

### 3. Finality and forks
**Q: What is finality?**
The point after which a block can no longer be reverted. Under proof of work finality is probabilistic (more confirmations, lower reorg risk); Ethereum's proof of stake reaches economic finality after a couple of epochs. A fork or reorg happens when nodes temporarily see different chains and the network settles on one.

### 4. Accounts and transactions
**Q: What does a transaction contain?**
Sender (from the signature), recipient, value, data (function call for a contract), nonce (prevents replay and orders transactions), gas limit, fee settings and the signature. An EOA is controlled by a private key and can start transactions; a contract account has code and storage.

### 5. The EVM and gas
**Q: Why does computation cost gas?**
Every node executes every transaction, so gas prices the resources used (computation, storage, bandwidth), stops infinite loops and spam, and pays validators. If gas runs out, the transaction reverts but the gas used is still paid.

### 6. Smart contract basics
**Q: Why can you not edit a deployed contract?**
The bytecode at an address is fixed, so rules cannot be secretly changed, which builds trust but means bugs stay. To change behaviour you deploy a new contract, or use an upgradeable proxy design.

### 7. Solidity data locations
**Q: Which costs most and why?**
`storage` (persistent state on-chain) is by far the most expensive, because every node must store it forever. `memory` is temporary and cheaper; `calldata` is read-only input and the cheapest. Minimise storage writes and cache storage reads in local variables.

### 8. Functions and visibility
**Q: `view` vs `pure`?**
`view` reads state but does not modify it; `pure` neither reads nor writes state. Both are free when called off-chain. Visibility: `public`, `external`, `internal`, `private`.

### 9. Mappings and structs
**Q: How do you iterate a mapping?**
You cannot; mappings have no key list. Keep a separate array of keys (watch its growth and gas), or index with events off-chain, or design so you only need lookups by key.

### 10. Events
**Q: Why use events over storage?**
Events write cheap logs that off-chain clients can filter and subscribe to, whereas storing history on-chain is expensive and contracts cannot read events anyway. Use storage only for state the contract needs.

### 11. Errors and modifiers
**Q: How do modifiers help access control?**
A modifier wraps a function with a check, for example `onlyOwner` runs `require(msg.sender == owner)` before the body. `require` validates inputs and conditions, `revert` with custom errors is cheaper than string messages, and a failed check undoes all state changes in the transaction.

### 12. Reentrancy
**Q: Explain the DAO hack and the fix.**
A contract sent ether to a caller before updating its balance; the attacker's fallback function called `withdraw` again, repeatedly draining funds. Fix with checks-effects-interactions (update state first, then send) and a `nonReentrant` guard.
```solidity
function withdraw() external {
    uint amount = balances[msg.sender];
    require(amount > 0);
    balances[msg.sender] = 0;                         // effect first
    (bool ok, ) = msg.sender.call{value: amount}("");  // interaction last
    require(ok);
}
```

### 13. Other vulnerabilities
**Q: Name three common smart contract bugs.**
Missing or wrong access control (anyone can call a privileged function); integer overflow in old Solidity (checked arithmetic since 0.8) and unsafe casts; using `tx.origin` for auth (phishing risk); also unchecked external call results, front-running, weak randomness, and unprotected `initialize` in proxies.

### 14. Front-running and MEV
**Q: How do you reduce front-running?**
Pending transactions are public, so bots can copy or reorder them. Use commit-reveal (commit a hash first, reveal later), slippage limits, batch auctions, private transaction relays, and avoid logic where the first caller wins an obvious profit.

### 15. Upgradeable contracts
**Q: What can go wrong with proxies?**
A proxy stores the state and uses `delegatecall` to run an implementation contract's code. Risks: storage layout collisions between versions (only append new variables), an unprotected initialiser, a compromised upgrade key (use a multisig and timelock), and function selector clashes. Patterns: Transparent and UUPS.

### 16. Token standards
**Q: Fungible vs non-fungible?**
Fungible tokens are interchangeable with identical value (ERC-20: balances, `transfer`, `approve`). Non-fungible tokens are unique, each `tokenId` with one owner (ERC-721). ERC-1155 supports both in one contract.

### 17. Oracles and randomness
**Q: Why can a contract not call an API?**
Every node must compute the same result, so contracts cannot make non-deterministic network calls. Oracles such as Chainlink bring external data (prices, randomness) on-chain, with trust moved to the oracle design. Never use `block.timestamp` or `blockhash` as a secure random source.

### 18. DAOs and voting
**Q: How do you prevent double voting?**
Record each voter per proposal in a mapping (`mapping(uint => mapping(address => bool)) voted`) and require it to be false before counting. Prevent Sybil attacks (many fake accounts) with token-weighted or allow-listed voting, and take voting power from a snapshot at an earlier block to defeat flash-loan vote buying. Set a voting window and a quorum.

### 19. dApp frontend
**Q: How does a UI send a transaction?**
The frontend uses a library such as ethers.js: a provider reads chain data, a signer (the user's wallet, for example MetaMask) signs and sends transactions, and the contract ABI plus address define the callable functions. Reads are free; writes cost gas and need user confirmation. Listen to events to update the UI after confirmation.

### 20. Tooling and testing
**Q: How do you test and deploy a contract?**
Write unit tests in Hardhat (JS/TS) or Foundry (Solidity), including failure cases and attack attempts, measure gas, and run static analysis such as Slither. Deploy to a local node first, then a testnet such as Sepolia with a script, verify the source on Etherscan, and audit before mainnet.
