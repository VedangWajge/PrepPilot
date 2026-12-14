# 8. Project: TrustForge, a Solidity micro-lending dApp (hackathon winner)

**Why they'll ask:** Interviewers love "Winner" and it's an unusual topic. Expect curiosity questions plus checks that you understand what a smart contract really is.

**Have ready before the interview:** a 30-second pitch, how the trust score is computed, what your DAO contract does, and your exact role in the team of 4.

| # | Topic | Expected questions |
|---|---|---|
| 1 | The pitch | What problem does TrustForge solve? Why does micro-lending need a blockchain at all? |
| 2 | Your role | What did you build vs. the other 3? How did you split the work in a 24/36-hour hackathon? |
| 3 | Blockchain basics | What is a blockchain? Blocks, hashes, immutability, consensus (PoW vs. PoS). |
| 4 | Smart contracts | What is a smart contract? Where does it run? Why can't you change it after deployment? |
| 5 | Ethereum accounts | EOA vs. contract account; what `msg.sender` is; private keys and wallets (MetaMask). |
| 6 | Gas | What is gas? Why do loops over unbounded arrays matter in Solidity? |
| 7 | On-chain trust scoring | How is the score calculated and updated? What data is on-chain vs. off-chain, and why? |
| 8 | DAO governance contract | How does voting on interest rates work? Proposal → vote → execute. Quorum. |
| 9 | Sybil attacks | What stops one person creating 100 wallets to vote? Token-weighted vs. one-member-one-vote. |
| 10 | Solidity data types | `mapping`, `struct`, `storage` vs. `memory` vs. `calldata`. |
| 11 | Function modifiers | Write an `onlyMember` modifier. `view` / `pure` / `payable`. |
| 12 | Events | Why emit events? How does the frontend listen to them? |
| 13 | Reentrancy | What is a reentrancy attack (The DAO hack)? Checks-effects-interactions; ReentrancyGuard. |
| 14 | Integer overflow | Why was it a problem before Solidity 0.8? What changed? |
| 15 | Frontend ↔ contract | How did the frontend talk to the contract (ethers.js/web3.js, ABI, provider, signer)? |
| 16 | Testing contracts | How did you test (Hardhat/Remix/Truffle)? Local chain, testnet deployment. |
| 17 | Oracles | How would you bring off-chain data (credit history) on-chain? Trust issues with oracles. |
| 18 | Loan default handling | What happens if a borrower doesn't repay? Collateral vs. reputation-only lending. |
| 19 | Web2 vs. Web3 trade-offs | Latency, cost, privacy (everything is public), user experience. |
| 20 | Hackathon lessons | What would you do differently? How did you present to judges? What made you win? |
