# 2. Data structures and algorithms

**Why they'll ask:** Every coding round. Practise saying the approach and the complexity aloud before you write code.

| # | Topic | Must-know points | Expected questions |
|---|---|---|---|
| 1 | Complexity analysis | Big-O for time and space; amortised cost | Why is appending to a dynamic array amortised O(1)? |
| 2 | Arrays and strings | Indexing, in-place edits, string immutability | Reverse a string in place. Check whether two strings are anagrams. |
| 3 | Two pointers | Sorted arrays, pairs, palindromes | Two-sum on a sorted array. Remove duplicates in place. |
| 4 | Sliding window | Fixed and variable windows | Longest substring without repeating characters. Max sum of a size-k subarray. |
| 5 | Hash maps and sets | O(1) average lookup; collisions | Two-sum with a hash map. How does a hash table handle collisions? |
| 6 | Prefix sums | Range sums in O(1) after an O(n) build | Subarray sum equals k. Product of array except self. |
| 7 | Linked lists | Pointers, dummy node, fast/slow | Reverse a list. Detect a cycle. Find the middle. Merge two sorted lists. |
| 8 | Stacks | LIFO, monotonic stack | Valid parentheses. Next greater element. Min stack. |
| 9 | Queues and deques | FIFO, sliding window maximum | Implement a queue with two stacks. Sliding window maximum. |
| 10 | Binary search | Search space, boundaries, answer-space search | Search a rotated sorted array. First and last position of a value. |
| 11 | Sorting | Merge, quick, heap sort; stability | Explain quicksort and its worst case. Why is merge sort stable? |
| 12 | Recursion and backtracking | Base case, choose / explore / undo | Generate subsets and permutations. Outline N-Queens. |
| 13 | Trees and BSTs | Traversals, depth, validation | Inorder and level-order traversal. Lowest common ancestor. Validate a BST. |
| 14 | Heaps and priority queues | Top-k, merging k lists | Kth largest element. Merge k sorted lists. How does a heap insert work? |
| 15 | Graphs: BFS and DFS | Adjacency list, visited set | Number of islands. Shortest path in an unweighted graph. Clone a graph. |
| 16 | Topological sort and cycles | Kahn's algorithm, DFS colouring | Course schedule. Detect a cycle in a directed graph. |
| 17 | Shortest paths and union-find | Dijkstra, disjoint sets | When does Dijkstra fail? Count connected components with union-find. |
| 18 | Dynamic programming (1D) | State, transition, memoisation | Climbing stairs, house robber, coin change. Top-down vs bottom-up? |
| 19 | Dynamic programming (2D) | Grid and sequence DP | Longest common subsequence. Unique paths. 0/1 knapsack. |
| 20 | Greedy and bit tricks | Exchange argument; XOR, masks | Merge intervals. Find the single number using XOR. |

## Answers

### 1. Complexity analysis
**Q: Why is appending to a dynamic array amortised O(1)?**
Most appends write into spare capacity in O(1). When full, the array allocates roughly double the space and copies everything, which costs O(n), but that happens only after n cheap appends, so the average cost per append is constant.

### 2. Arrays and strings
**Q: Reverse a string in place.**
Strings are immutable in Python and Java, so convert to a list or char array, then swap with two pointers: `i, j = 0, n - 1; while i < j: a[i], a[j] = a[j], a[i]; i += 1; j -= 1`. O(n) time, O(1) extra space for the array version.

**Q: Check whether two strings are anagrams.**
If the lengths differ, no. Otherwise compare character counts (`Counter(a) == Counter(b)`) in O(n) time and O(1) space for a fixed alphabet. Sorting both also works in O(n log n).

### 3. Two pointers
**Q: Two-sum on a sorted array.**
Put pointers at both ends. If the sum is too small move the left pointer right; too large move the right pointer left; equal means found. O(n) time, O(1) space.

**Q: Remove duplicates in place.**
Keep a write pointer `k`. For each element, if it differs from `a[k-1]`, write it at `a[k]` and increment `k`. Return `k`. O(n) time, O(1) space, and it relies on the array being sorted.

### 4. Sliding window
**Q: Longest substring without repeating characters.**
Expand the right edge, store each character's last index in a dict; if the character is already inside the window, move the left edge to one past its last index. Track the best length. O(n) time, O(alphabet) space.

**Q: Max sum of a size-k subarray.**
Compute the first window's sum, then slide: add the new element, subtract the one leaving, track the maximum. O(n) time instead of O(nk).

### 5. Hash maps and sets
**Q: Two-sum with a hash map.**
For each number, check whether `target - x` is already in the map of seen values and indexes; if so return the pair, otherwise store `x`. One pass, O(n) time, O(n) space.

**Q: How does a hash table handle collisions?**
Chaining stores colliding items in a list per bucket; open addressing probes for another free slot. A good hash function and resizing at a load-factor threshold keep operations O(1) on average.

### 6. Prefix sums
**Q: Subarray sum equals k.**
Keep a running prefix sum and a dict counting earlier prefix sums. For each position, add `count[prefix - k]` to the answer, then record the current prefix. Handles negatives, O(n) time. Seed the dict with `{0: 1}`.

**Q: Product of array except self.**
Make a left pass storing the product of everything to the left, then a right pass multiplying by the running product of everything to the right. No division, O(n) time, O(1) extra space beyond the output.

### 7. Linked lists
**Q: Reverse a list.**
Walk with `prev = None`; for each node save `next`, point `node.next = prev`, advance both. Return `prev`. O(n) time, O(1) space.

**Q: Detect a cycle.**
Floyd's algorithm: a slow pointer moves one step and a fast pointer two; if they ever meet there is a cycle, if fast reaches the end there is none. O(n) time, O(1) space.

**Q: Find the middle.**
Fast and slow pointers: when fast reaches the end, slow is at the middle.

**Q: Merge two sorted lists.**
Use a dummy head and a tail pointer; repeatedly attach the smaller of the two current nodes, then attach whatever remains. O(n + m).

### 8. Stacks
**Q: Valid parentheses.**
Push opening brackets; on a closing bracket the stack top must be its match, otherwise invalid. At the end the stack must be empty. O(n).

**Q: Next greater element.**
Iterate with a monotonic decreasing stack of indexes; when the current value is greater than the stack top, pop and set the popped element's answer to the current value. Each element is pushed and popped once: O(n).

**Q: Min stack.**
Store with each pushed value the minimum so far (or keep a second stack of minimums), so `get_min` is O(1) alongside push and pop.

### 9. Queues and deques
**Q: Implement a queue with two stacks.**
Push onto an `in` stack. For pop, if the `out` stack is empty move everything from `in` to `out` (reversing order), then pop from `out`. Amortised O(1) per operation.

**Q: Sliding window maximum.**
Keep a deque of indexes whose values are decreasing. Drop indexes that left the window from the front and smaller values from the back before adding the new index; the front is the maximum. O(n).

### 10. Binary search
**Q: Search a rotated sorted array.**
At each step one half is sorted. Check which half is sorted, then whether the target lies within it, and discard the other half. O(log n).

**Q: First and last position of a value.**
Run binary search twice, once biased to keep searching left after a match and once to the right. O(log n).

### 11. Sorting
**Q: Explain quicksort and its worst case.**
Pick a pivot, partition into smaller and larger parts, recurse on each. Average O(n log n); worst case O(n^2) when pivots are consistently bad (sorted input with a naive pivot). A random or median-of-three pivot avoids this. It sorts in place but is not stable.

**Q: Why is merge sort stable?**
When merging, equal elements are taken from the left half first, so their original order is preserved. It is O(n log n) always but needs O(n) extra space.

### 12. Recursion and backtracking
**Q: Generate subsets and permutations.**
Template: choose an element, recurse, undo the choice. For subsets, at each index either include or exclude the item (2^n results). For permutations, track which items are used and build until the path has length n (n! results).

**Q: Outline N-Queens.**
Place one queen per row; for each column check it is not in an already used column or diagonal (sets for `col`, `row - col`, `row + col`); recurse to the next row, and backtrack on failure.

### 13. Trees and BSTs
**Q: Inorder and level-order traversal.**
Inorder: left, node, right (recursion or a stack); it yields sorted order for a BST. Level-order uses a queue, processing one level at a time. Both O(n).

**Q: Lowest common ancestor.**
For a binary tree: recurse; return the node if it equals either target; if both sides return a node, the current node is the LCA. For a BST, walk down using the ordering. O(h).

**Q: Validate a BST.**
Recurse with an allowed (low, high) range for each node, or check that an inorder traversal is strictly increasing. Comparing only with direct children is wrong.

### 14. Heaps and priority queues
**Q: Kth largest element.**
Keep a min-heap of size k; push each element and pop when the size exceeds k. The heap top is the answer. O(n log k). Quickselect gives O(n) average.

**Q: Merge k sorted lists.**
Put each list's head in a min-heap; pop the smallest, append it to the result, push that list's next node. O(N log k) for N total elements.

**Q: How does a heap insert work?**
Add the item at the end of the array and sift it up, swapping with its parent while it is smaller (min-heap). O(log n). Pop swaps the root with the last item and sifts down.

### 15. Graphs: BFS and DFS
**Q: Number of islands.**
Scan the grid; on each unvisited land cell run DFS or BFS to mark the whole island as visited and increment the count. O(rows x cols).

**Q: Shortest path in an unweighted graph.**
BFS from the source, tracking distance per node; the first time you reach a node is the shortest distance. O(V + E).

**Q: Clone a graph.**
DFS or BFS with a dict mapping original node to copy; create the copy when first seen, and connect copies of neighbours.

### 16. Topological sort and cycles
**Q: Course schedule.**
Build a graph of prerequisites with in-degrees. Kahn's algorithm: repeatedly take nodes with in-degree 0; if you process all courses it is possible, otherwise there is a cycle. O(V + E).

**Q: Detect a cycle in a directed graph.**
DFS with three states (unvisited, in the current path, done); reaching a node that is in the current path means a cycle. Or use Kahn's algorithm and check that every node was processed.

### 17. Shortest paths and union-find
**Q: When does Dijkstra fail?**
With negative edge weights, because it assumes a finalised node can never be improved. Use Bellman-Ford for negative weights (and to detect negative cycles).

**Q: Count connected components with union-find.**
Start with n components; for each edge, find the roots of both ends and union them (decrement the count if they differed). With path compression and union by rank it is nearly O(1) per operation.

### 18. Dynamic programming (1D)
**Q: Climbing stairs, house robber, coin change.**
Stairs: `dp[i] = dp[i-1] + dp[i-2]`. House robber: `dp[i] = max(dp[i-1], dp[i-2] + nums[i])`. Coin change (min coins): `dp[a] = min(dp[a - c] + 1)` over coins c. Define state, transition and base case first.

**Q: Top-down vs bottom-up?**
Top-down is recursion plus memoisation: easy to write, computes only needed states, but has recursion overhead. Bottom-up fills a table iteratively, avoids recursion limits and often allows space optimisation.

### 19. Dynamic programming (2D)
**Q: Longest common subsequence.**
`dp[i][j]` = LCS length of the first i and j characters: if characters match, `dp[i-1][j-1] + 1`, else `max(dp[i-1][j], dp[i][j-1])`. O(nm) time.

**Q: Unique paths.**
`dp[i][j] = dp[i-1][j] + dp[i][j-1]` with the first row and column as 1 (or blocked cells as 0). Can be reduced to one row.

**Q: 0/1 knapsack.**
`dp[i][w] = max(dp[i-1][w], value[i] + dp[i-1][w - weight[i]])` when the item fits. Iterate weights downward if using a 1D array so each item is used once. O(nW).

### 20. Greedy and bit tricks
**Q: Merge intervals.**
Sort by start; keep a result list; if the next interval starts at or before the last interval's end, extend the end to the max of both, otherwise append it. O(n log n).

**Q: Find the single number using XOR.**
XOR of all elements cancels every pair (`a ^ a = 0`, `a ^ 0 = a`), leaving the number that appears once. O(n) time, O(1) space.
