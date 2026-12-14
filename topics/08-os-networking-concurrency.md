# 8. OS, networking and concurrency

**Why they'll ask:** Fundamentals questions that separate memorised answers from real understanding.

| # | Topic | Must-know points | Expected questions |
|---|---|---|---|
| 1 | Process vs thread | Memory isolation, cost of switching | What do threads share and what do they not? |
| 2 | Context switching | Saving and restoring state | Why is a context switch expensive? |
| 3 | CPU scheduling | FCFS, SJF, round robin, priority | What is starvation and how is it avoided? |
| 4 | Synchronisation | Mutex, semaphore, monitor | Mutex vs semaphore? |
| 5 | Race conditions | Critical sections, atomic operations | Show a race condition with a counter and fix it. |
| 6 | Deadlock | Four Coffman conditions | How do you prevent or detect a deadlock? |
| 7 | Producer-consumer | Bounded buffer | Implement it with a queue and a lock. |
| 8 | Memory management | Stack vs heap, paging, segmentation | What is virtual memory? |
| 9 | Page replacement and thrashing | LRU, FIFO | What is a page fault? What causes thrashing? |
| 10 | I/O models | Blocking, non-blocking, async, epoll | How can one thread serve thousands of connections? |
| 11 | Files and inodes | File descriptors, links | Hard link vs symbolic link? |
| 12 | OSI and TCP/IP models | Layers and their roles | Which layer is HTTP, TCP, IP? |
| 13 | TCP vs UDP | Reliability, ordering, handshakes | Explain the 3-way handshake. When use UDP? |
| 14 | DNS | Resolution steps, caching, TTL | What happens when you type a URL and press enter? |
| 15 | HTTP/1.1, 2 and 3 | Multiplexing, head-of-line blocking | What does HTTP/2 improve? |
| 16 | WebSockets | Upgrade handshake, full duplex | WebSocket vs polling vs SSE? |
| 17 | IP, subnets, NAT | Addressing, private ranges | Why is NAT needed? |
| 18 | Linux basics | `ps`, `top`, `grep`, `chmod`, pipes | How do you find which process uses a port? |
| 19 | Concurrency vs parallelism | Interleaving vs simultaneous | Give an example of each. |
| 20 | Concurrency in practice | Thread pools, async, queues | How do you pick a pool size? |
