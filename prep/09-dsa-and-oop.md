# 9. Data structures, algorithms and OOP (250+ LeetCode)

**Why they'll ask:** Every Jr SDE loop has at least one coding round, and "250+ LeetCode" sets the bar at a medium problem solved cleanly while you explain your thinking.

**Have ready before the interview:** a pattern for each topic below, time/space complexity said out loud, and 2–3 problems you can explain as "my favourite".

| # | Topic | Expected questions |
|---|---|---|
| 1 | Big-O analysis | Complexity of your solution? Amortised O(1) for dynamic array append: why? |
| 2 | Arrays & hashing | Two Sum, Group Anagrams, Top K Frequent Elements, Longest Consecutive Sequence. |
| 3 | Two pointers | 3Sum, Container With Most Water, remove duplicates in place. |
| 4 | Sliding window | Longest substring without repeating characters; minimum window substring. |
| 5 | Prefix sums | Subarray sum equals K (prefix sum + hashmap); range sum queries. |
| 6 | Binary search | Search in rotated sorted array; binary search on the answer (Koko eating bananas). |
| 7 | Stacks | Valid parentheses; monotonic stack (daily temperatures, next greater element). |
| 8 | Linked lists | Reverse a list; detect a cycle (Floyd's); merge two sorted lists; find the middle. |
| 9 | Trees & traversals | In/pre/post-order iteratively; level-order BFS; max depth; diameter. |
| 10 | Binary search trees | Validate BST; kth smallest; lowest common ancestor. |
| 11 | Heaps / priority queues | Kth largest element; merge k sorted lists; median from a data stream. |
| 12 | Graphs: BFS/DFS | Number of islands; clone graph; shortest path in an unweighted grid. |
| 13 | Topological sort | Course Schedule I/II (Kahn's algorithm vs. DFS); cycle detection. |
| 14 | Shortest paths & union-find | Dijkstra (network delay time); union-find with path compression (number of provinces). |
| 15 | Recursion & backtracking | Subsets, permutations, combination sum, N-Queens: the template. |
| 16 | Dynamic programming, 1D | Climbing stairs, house robber, coin change; memoisation vs. tabulation. |
| 17 | Dynamic programming, 2D | Longest common subsequence; edit distance; unique paths; 0/1 knapsack. |
| 18 | Greedy & intervals | Merge intervals; meeting rooms II; jump game; why greedy works (exchange argument). |
| 19 | OOP principles | The 4 pillars with code examples; SOLID; composition vs. inheritance; Python's MRO. |
| 20 | Low-level design | Design an LRU cache (hashmap + doubly linked list), a parking lot, or a rate limiter class. |

## Coding-round routine (say this out loud)
1. Restate the problem, ask about constraints and edge cases.
2. Give the brute force + its complexity.
3. Optimise, naming the pattern ("this is a sliding window because…").
4. Code cleanly, using meaningful names.
5. Dry-run on a small example, then edge cases (empty input, single element, duplicates, negatives).
6. Restate the final time/space complexity.

## Must-be-able-to-write-in-10-minutes
LRU cache · binary search (no off-by-one) · BFS on a grid · reverse linked list · merge intervals · topological sort · coin change DP
