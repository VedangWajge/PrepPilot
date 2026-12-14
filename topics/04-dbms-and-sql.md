# 4. DBMS and SQL

**Why they'll ask:** Almost every backend interview has SQL. Be ready to write queries by hand.

| # | Topic | Must-know points | Expected questions |
|---|---|---|---|
| 1 | Relational model and keys | Primary, foreign, candidate, composite keys | Primary key vs unique key? Can a table have two primary keys? |
| 2 | Normalisation | 1NF, 2NF, 3NF, BCNF | Normalise a given table. Why denormalise on purpose? |
| 3 | ACID | Atomicity, consistency, isolation, durability | Explain each with a bank transfer. |
| 4 | Transactions | BEGIN, COMMIT, ROLLBACK, savepoints | What happens if the app crashes in the middle of a transaction? |
| 5 | Isolation levels | Read uncommitted, read committed, repeatable read, serializable | What are dirty, non-repeatable and phantom reads? |
| 6 | Locks and deadlocks | Row vs table locks, lock ordering | How does a deadlock happen and how do you avoid it? |
| 7 | Joins | INNER, LEFT, RIGHT, FULL, CROSS, self join | Difference between INNER and LEFT join with an example. |
| 8 | Aggregation | GROUP BY, HAVING, COUNT, SUM, AVG | WHERE vs HAVING? Top customer per city. |
| 9 | Subqueries and CTEs | Correlated subqueries, `WITH` | Subquery vs join? Write a recursive CTE for a hierarchy. |
| 10 | Window functions | ROW_NUMBER, RANK, DENSE_RANK, LAG, LEAD | Second highest salary per department. Running total. |
| 11 | Indexes | B-tree, clustered vs non-clustered | How does an index speed up reads and slow down writes? |
| 12 | Composite and covering indexes | Left-most prefix rule | Does an index on (a, b) help `WHERE b = 1`? |
| 13 | Query optimisation | `EXPLAIN`, full scans, selectivity | How do you find and fix a slow query? |
| 14 | N+1 query problem | Queries inside a loop | What is it and how do you fix it (join, batch, `IN`)? |
| 15 | Constraints and NULL | NOT NULL, CHECK, DEFAULT, NULL semantics | Why does `NULL = NULL` not return true? |
| 16 | Views and stored procedures | Virtual tables, triggers | View vs materialised view? |
| 17 | Pagination | OFFSET vs keyset | Why is `OFFSET 100000` slow? |
| 18 | Replication and sharding | Leader/follower, partitioning | Replication vs sharding? What is replica lag? |
| 19 | SQL vs NoSQL | Consistency vs flexibility | How would you choose for a given product? |
| 20 | Classic queries | Duplicates, nth highest, delete duplicates, join three tables | Write: find duplicate emails; employees earning more than their manager. |

## Answers

### 1. Relational model and keys
**Q: Primary key vs unique key?**
A primary key uniquely identifies a row, cannot be NULL, and there is only one per table. A unique key also enforces uniqueness but allows NULLs (how many depends on the database) and a table can have several.

**Q: Can a table have two primary keys?**
No, only one primary key, but it can be composite (made of several columns). Other candidate keys can be enforced with unique constraints.

### 2. Normalisation
**Q: Normalise a given table.**
1NF: atomic values, no repeating groups. 2NF: no partial dependency on part of a composite key. 3NF: no transitive dependency (non-key columns depend only on the key). Example: an orders table holding customer name and city repeats them per order, so move customers to their own table and reference `customer_id`.

**Q: Why denormalise on purpose?**
To avoid expensive joins on read-heavy paths (reports, dashboards) by storing duplicated or precomputed data, accepting extra storage and the work of keeping copies consistent.

### 3. ACID
**Q: Explain each with a bank transfer.**
Atomicity: debit and credit both happen or neither. Consistency: rules (such as non-negative balance) hold before and after. Isolation: concurrent transfers do not see each other's half-finished state. Durability: once committed, the transfer survives a crash (write-ahead log).

### 4. Transactions
**Q: What happens if the app crashes in the middle of a transaction?**
Uncommitted changes are rolled back on recovery using the transaction log, so the database returns to the last consistent state. Only committed transactions persist.

### 5. Isolation levels
**Q: What are dirty, non-repeatable and phantom reads?**
Dirty read: seeing another transaction's uncommitted data. Non-repeatable read: reading the same row twice and getting different values because another transaction committed a change. Phantom read: re-running a range query and getting new rows. Read committed prevents dirty reads, repeatable read also prevents non-repeatable reads, serializable prevents phantoms too, at a cost in concurrency.

### 6. Locks and deadlocks
**Q: How does a deadlock happen and how do you avoid it?**
Transaction A locks row 1 and waits for row 2 while B holds row 2 and waits for row 1. Avoid by acquiring locks in a consistent order, keeping transactions short, and retrying; databases detect deadlocks and abort one transaction as the victim.

### 7. Joins
**Q: Difference between INNER and LEFT join with an example.**
INNER returns only rows with a match in both tables. LEFT returns every row from the left table, with NULLs where the right has no match. Customers LEFT JOIN orders lists customers with no orders; INNER JOIN would drop them.

### 8. Aggregation
**Q: WHERE vs HAVING?**
`WHERE` filters rows before grouping; `HAVING` filters groups after aggregation (for example `HAVING COUNT(*) > 5`).

**Q: Top customer per city.**
```sql
SELECT city, customer_id, total FROM (
  SELECT city, customer_id, SUM(amount) AS total,
         RANK() OVER (PARTITION BY city ORDER BY SUM(amount) DESC) AS rnk
  FROM orders GROUP BY city, customer_id
) t WHERE rnk = 1;
```

### 9. Subqueries and CTEs
**Q: Subquery vs join?**
Often equivalent and optimisers may rewrite them. Joins are usually clearer when you need columns from both tables; `EXISTS`/`IN` subqueries read well for existence checks. A correlated subquery runs per outer row, which can be slow.

**Q: Write a recursive CTE for a hierarchy.**
```sql
WITH RECURSIVE tree AS (
  SELECT id, manager_id, name, 1 AS depth FROM employees WHERE manager_id IS NULL
  UNION ALL
  SELECT e.id, e.manager_id, e.name, t.depth + 1
  FROM employees e JOIN tree t ON e.manager_id = t.id
)
SELECT * FROM tree;
```

### 10. Window functions
**Q: Second highest salary per department.**
```sql
SELECT * FROM (
  SELECT *, DENSE_RANK() OVER (PARTITION BY dept ORDER BY salary DESC) AS r
  FROM employees
) t WHERE r = 2;
```
`DENSE_RANK` handles ties without skipping numbers; `RANK` leaves gaps; `ROW_NUMBER` always differs.

**Q: Running total.**
`SUM(amount) OVER (ORDER BY order_date ROWS UNBOUNDED PRECEDING)`.

### 11. Indexes
**Q: How does an index speed up reads and slow down writes?**
A B-tree index lets the database find rows in O(log n) instead of scanning the whole table. Every insert, update or delete must also update the index, and indexes take storage, so index the columns used in filters, joins and sorts, not everything. A clustered index defines the physical row order (one per table); non-clustered indexes point to the rows.

### 12. Composite and covering indexes
**Q: Does an index on (a, b) help `WHERE b = 1`?**
Generally no. Composite indexes follow the left-most prefix rule: they help `a`, and `a AND b`, but not `b` alone. A covering index contains every column the query needs, so the table need not be read at all.

### 13. Query optimisation
**Q: How do you find and fix a slow query?**
Run `EXPLAIN` (or `EXPLAIN ANALYZE`) to see the plan: look for full table scans, bad join order and large row estimates. Then add or adjust indexes, select only needed columns, avoid functions on indexed columns in `WHERE`, fix N+1 patterns, and re-measure.

### 14. N+1 query problem
**Q: What is it and how do you fix it?**
One query fetches N parent rows, then the code runs one extra query per row (N+1 total). Fix with a join, a batched `WHERE id IN (...)` query, or the ORM's eager loading (`select_related`, `prefetch_related`, `joinedload`).

### 15. Constraints and NULL
**Q: Why does `NULL = NULL` not return true?**
NULL means unknown, so comparing two unknowns yields unknown, not true. Use `IS NULL` / `IS NOT NULL`. Also, aggregates like `COUNT(col)` ignore NULLs and `NOT IN` with a NULL in the list returns no rows.

### 16. Views and stored procedures
**Q: View vs materialised view?**
A view is a saved query that runs each time you read it. A materialised view stores the result physically, so reads are fast but it must be refreshed and can be stale.

### 17. Pagination
**Q: Why is `OFFSET 100000` slow?**
The database still has to read and discard the first 100000 rows. Keyset (seek) pagination uses `WHERE id > last_seen_id ORDER BY id LIMIT 20`, which uses an index and stays fast on deep pages.

### 18. Replication and sharding
**Q: Replication vs sharding?**
Replication copies the same data to several nodes for availability and read scaling. Sharding splits data across nodes so each holds a subset, to scale writes and storage; it adds complexity (cross-shard joins, rebalancing).

**Q: What is replica lag?**
The delay before a change on the primary appears on a replica, so a read right after a write may return stale data. Read your own writes from the primary when it matters.

### 19. SQL vs NoSQL
**Q: How would you choose for a given product?**
SQL when you need relationships, transactions and ad-hoc queries on structured data. NoSQL when the schema varies or evolves quickly, you need very high write throughput or horizontal scale, or the access pattern is simple (key lookups, documents). Often a product uses both.

### 20. Classic queries
**Q: Find duplicate emails.**
```sql
SELECT email, COUNT(*) FROM users GROUP BY email HAVING COUNT(*) > 1;
```

**Q: Employees earning more than their manager.**
```sql
SELECT e.name FROM employees e
JOIN employees m ON e.manager_id = m.id
WHERE e.salary > m.salary;
```
