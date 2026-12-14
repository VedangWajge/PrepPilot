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
