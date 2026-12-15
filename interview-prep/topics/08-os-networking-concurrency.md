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

## Answers

### 1. Process vs thread
**Q: What do threads share and what do they not?**
Threads in one process share the heap, code, globals and open files, so they communicate easily but need synchronisation. Each thread has its own stack, registers and program counter. Processes have separate address spaces, so they are isolated and heavier to create.

### 2. Context switching
**Q: Why is a context switch expensive?**
The OS must save one task's registers and state, load another's, and the CPU caches and TLB are often invalidated, so the new task starts "cold". Process switches cost more than thread switches because the address space changes too.

### 3. CPU scheduling
**Q: What is starvation and how is it avoided?**
A process waits indefinitely because others keep getting priority (a low-priority task under strict priority scheduling). Aging, which gradually raises the priority of waiting tasks, and fair algorithms such as round robin prevent it.

### 4. Synchronisation
**Q: Mutex vs semaphore?**
A mutex is a lock owned by one thread at a time, used for mutual exclusion and released by the thread that took it. A semaphore is a counter allowing up to N concurrent holders (a pool of connections) and can be signalled by a different thread. A binary semaphore is similar to a mutex but has no ownership.

### 5. Race conditions
**Q: Show a race condition with a counter and fix it.**
`counter += 1` is read, add, write; two threads can read the same value and both write back `n+1`, losing an update. Fix with a lock around the update, an atomic operation, or by avoiding shared mutable state.
```python
lock = threading.Lock()
with lock:
    counter += 1
```

### 6. Deadlock
**Q: How do you prevent or detect a deadlock?**
It needs all four Coffman conditions: mutual exclusion, hold and wait, no pre-emption, circular wait. Break one: acquire locks in a fixed global order (no circular wait), take all locks at once, use timeouts or `try_lock`, or detect cycles in a wait-for graph and abort a victim.

### 7. Producer-consumer
**Q: Implement it with a queue and a lock.**
Use a bounded thread-safe queue: producers `put` (blocking when full), consumers `get` (blocking when empty). In Python, `queue.Queue(maxsize=n)` handles the locking; manually use a lock with two condition variables (not full, not empty).

### 8. Memory management
**Q: What is virtual memory?**
Each process sees its own large contiguous address space; the OS and hardware map virtual pages to physical frames (or disk) with page tables. It gives isolation, lets programs use more memory than RAM, and allows sharing. The stack holds call frames and locals and is managed automatically; the heap holds dynamically allocated data.

### 9. Page replacement and thrashing
**Q: What is a page fault?**
Accessing a page that is not in RAM; the OS loads it from disk, evicting another page if needed using a policy such as LRU or FIFO.

**Q: What causes thrashing?**
Too many processes whose working sets do not fit in memory, so the system spends most of its time swapping pages instead of doing work. Reduce load or add memory.

### 10. I/O models
**Q: How can one thread serve thousands of connections?**
With non-blocking I/O and an event loop using `epoll`/`kqueue`: the thread asks the OS which sockets are ready and handles only those, never waiting on a single connection. This is how Node.js, nginx and `asyncio` work.

### 11. Files and inodes
**Q: Hard link vs symbolic link?**
A hard link is another directory entry pointing to the same inode (same file, data lives until all links are removed, cannot cross file systems). A symbolic link is a small file containing a path to another file; it can cross file systems and break if the target is removed.

### 12. OSI and TCP/IP models
**Q: Which layer is HTTP, TCP, IP?**
HTTP is application layer (7), TCP is transport (4), IP is network (3). Below are data link (Ethernet, Wi-Fi) and physical. TCP/IP groups these into application, transport, internet and link layers.

### 13. TCP vs UDP
**Q: Explain the 3-way handshake.**
Client sends SYN, server replies SYN-ACK, client sends ACK; now both sides have agreed on initial sequence numbers and the connection is established. TCP then provides reliable, ordered delivery with retransmission, flow control and congestion control.

**Q: When use UDP?**
When low latency matters more than reliability: video calls, gaming, DNS lookups, streaming. There is no handshake, ordering or retransmission; the application handles loss if needed (QUIC builds reliability on top of UDP).

### 14. DNS
**Q: What happens when you type a URL and press enter?**
The browser checks its caches, then DNS resolves the domain (resolver, root, TLD, authoritative server) to an IP; it opens a TCP connection and TLS handshake for HTTPS; sends the HTTP request; the server (often behind a load balancer and CDN) responds; the browser parses HTML and loads CSS, JS and images, then renders the page.

### 15. HTTP/1.1, 2 and 3
**Q: What does HTTP/2 improve?**
Multiplexing many requests over one connection, header compression and optional server push, fixing HTTP/1.1's need for many connections. HTTP/2 still suffers TCP head-of-line blocking; HTTP/3 runs over QUIC (UDP) to avoid it and speeds up connection setup.

### 16. WebSockets
**Q: WebSocket vs polling vs SSE?**
Polling repeatedly asks the server (wasteful, delayed). Long polling holds a request open until data is ready. SSE is a one-way server-to-client stream over HTTP with automatic reconnect. A WebSocket starts as an HTTP upgrade and then gives a persistent full-duplex channel, best for chat and live collaboration.

### 17. IP, subnets, NAT
**Q: Why is NAT needed?**
IPv4 addresses are scarce, so devices on a private network (10.x, 172.16-31.x, 192.168.x) share one public address; the router rewrites addresses and ports and keeps a translation table. A subnet mask divides an address into network and host parts (for example `/24` is 256 addresses).

### 18. Linux basics
**Q: How do you find which process uses a port?**
`lsof -i :8080` or `ss -ltnp | grep 8080`; then `kill <pid>` if needed. Other essentials: `ps aux`, `top`, `grep`, `tail -f`, `chmod`, `df -h`, and pipes to combine them.

### 19. Concurrency vs parallelism
**Q: Give an example of each.**
Concurrency is dealing with many things at once by interleaving (one cook switching between dishes, or one thread serving many sockets). Parallelism is doing many things at the same instant on multiple cores (several cooks, or processes on several CPUs).

### 20. Concurrency in practice
**Q: How do you pick a pool size?**
For CPU-bound work, about the number of cores. For I/O-bound work, more threads than cores, estimated from the ratio of waiting to computing time (cores x (1 + wait/compute)), then tuned by measuring throughput and latency. Bound the pool and the queue so overload fails visibly instead of exhausting memory.
