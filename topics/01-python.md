# 1. Python

**Why they'll ask:** Python is the most common language for Jr SDE screens. Expect language-internals questions, not just syntax.

| # | Topic | Must-know points | Expected questions |
|---|---|---|---|
| 1 | Data types and mutability | int/str/tuple immutable; list/dict/set mutable; hashability | Why can a list not be a dict key? What does "immutable" mean for a tuple holding a list? |
| 2 | Lists, tuples, sets, dicts | Big-O of each operation; dict keeps insertion order | When would you use a set over a list? Cost of `in` for each? |
| 3 | Comprehensions | Faster and more readable than loops; own scope | Rewrite this loop as a comprehension. When is a comprehension a bad idea? |
| 4 | Generators and `yield` | Lazy evaluation, constant memory, single pass | Generator vs list? Write a generator that reads a huge file in chunks. |
| 5 | Iterators and iterables | `__iter__`, `__next__`, `StopIteration` | How does a `for` loop work under the hood? |
| 6 | Functions, `*args`, `**kwargs` | Default values are evaluated once | Why is `def f(x=[])` a bug? Positional vs keyword arguments? |
| 7 | Closures and scope (LEGB) | `nonlocal`, late binding in loops | What does a closure capture? Why do lambdas in a loop all return the last value? |
| 8 | Decorators | A function that wraps a function; `functools.wraps` | Write a timing or retry decorator. How do decorators with arguments work? |
| 9 | Context managers | `with`, `__enter__`/`__exit__`, `contextlib` | Why use `with open(...)`? Write your own context manager. |
| 10 | OOP in Python | Classes, `__init__`, inheritance, MRO | What is the MRO? How does `super()` work with multiple inheritance? |
| 11 | Dunder methods | `__repr__` vs `__str__`, `__eq__`/`__hash__`, `__len__` | Why define `__hash__` when you define `__eq__`? |
| 12 | Static, class and property methods | `@staticmethod`, `@classmethod`, `@property` | When use a classmethod as an alternate constructor? |
| 13 | Exceptions | `try/except/else/finally`, custom exceptions, chaining | Difference between `else` and `finally`? Why not a bare `except:`? |
| 14 | Memory management | Reference counting plus a cyclic garbage collector | What is a reference cycle? What does `del` actually do? |
| 15 | Shallow vs deep copy | `copy.copy` vs `copy.deepcopy` | What happens when you copy a nested list with `[:]`? |
| 16 | `is` vs `==` | Identity vs equality; small-int caching | Why can `a is b` be True for small ints but not large ones? |
| 17 | The GIL | One thread runs Python bytecode at a time | Do threads speed up CPU-bound code? When use `multiprocessing`? |
| 18 | `asyncio` | Event loop, `async`/`await`, cooperative scheduling | Threads vs asyncio? What blocks an event loop? |
| 19 | Modules, packages, virtual envs | `__name__ == "__main__"`, imports, `venv`, `pip` | What does `if __name__ == "__main__"` do? How do you manage dependencies? |
| 20 | Type hints and testing | `typing`, dataclasses, `pytest`, fixtures, mocks | What are dataclasses good for? How do you mock an external API call in a test? |

## Answers

### 1. Data types and mutability
**Q: Why can a list not be a dict key?**
Dict keys must be hashable, meaning their hash never changes while they are in the dict. A list is mutable, so its contents (and any hash based on them) could change and the dict would lose the entry. Tuples of hashable items, strings, ints and frozensets are fine.

**Q: What does "immutable" mean for a tuple holding a list?**
The tuple's references cannot be changed (no reassigning or adding items), but the list inside is still mutable, so `t[0].append(1)` works. Such a tuple is also unhashable because hashing needs every element to be hashable.

### 2. Lists, tuples, sets, dicts
**Q: When would you use a set over a list?**
When you need fast membership tests, uniqueness, or set operations (union, intersection, difference) and order does not matter.

**Q: Cost of `in` for each?**
List: O(n), it scans. Set and dict: O(1) on average via hashing (O(n) worst case with collisions). Tuples are O(n) like lists.

### 3. Comprehensions
**Q: Rewrite this loop as a comprehension.**
`result = []` then `for x in nums: if x % 2 == 0: result.append(x * x)` becomes `result = [x * x for x in nums if x % 2 == 0]`. Dict and set versions use `{k: v for ...}` and `{x for ...}`.

**Q: When is a comprehension a bad idea?**
When it gets nested or has several conditions and becomes hard to read, when it has side effects, or when you only need to iterate once and a generator expression `( ... )` would save memory.

### 4. Generators and `yield`
**Q: Generator vs list?**
A list builds everything in memory up front. A generator produces one value at a time on demand, uses constant memory, and can be infinite, but it can be iterated only once and has no indexing or length.

**Q: Write a generator that reads a huge file in chunks.**
```python
def read_chunks(path, size=1024 * 1024):
    with open(path, "rb") as f:
        while chunk := f.read(size):
            yield chunk
```
Lazy reads mean the whole file is never in memory.

### 5. Iterators and iterables
**Q: How does a `for` loop work under the hood?**
It calls `iter(obj)` to get an iterator (using `__iter__`), then repeatedly calls `next()` (using `__next__`) until `StopIteration` is raised, which ends the loop. An iterable returns an iterator; an iterator also returns itself from `__iter__`.

### 6. Functions, `*args`, `**kwargs`
**Q: Why is `def f(x=[])` a bug?**
Default values are evaluated once, when the function is defined, so every call shares the same list and mutations persist between calls. Use `x=None` and create the list inside: `if x is None: x = []`.

**Q: Positional vs keyword arguments?**
Positional arguments are matched by order, keyword arguments by name (`f(a=1)`). `*args` collects extra positionals into a tuple, `**kwargs` collects extra keywords into a dict. A `*` or `/` in the signature can force keyword-only or positional-only parameters.

### 7. Closures and scope (LEGB)
**Q: What does a closure capture?**
It captures variables (not values) from the enclosing scope, keeping them alive after the outer function returns. Name lookup follows Local, Enclosing, Global, Built-in; use `nonlocal` to rebind an enclosing variable.

**Q: Why do lambdas in a loop all return the last value?**
The lambda looks up the loop variable when it is called, not when it is created (late binding), and by then the loop has finished. Fix with a default argument: `lambda i=i: i`.

### 8. Decorators
**Q: Write a timing or retry decorator.**
```python
import functools, time

def retry(times=3, delay=0.5):
    def deco(fn):
        @functools.wraps(fn)
        def wrapper(*a, **kw):
            for attempt in range(times):
                try:
                    return fn(*a, **kw)
                except Exception:
                    if attempt == times - 1:
                        raise
                    time.sleep(delay)
        return wrapper
    return deco
```

**Q: How do decorators with arguments work?**
`@retry(3)` first calls `retry(3)`, which returns the real decorator, which is then applied to the function. That is why there are three nested functions. `functools.wraps` keeps the original name and docstring.

### 9. Context managers
**Q: Why use `with open(...)`?**
It guarantees the file is closed when the block exits, even if an exception is raised, so you do not leak file handles.

**Q: Write your own context manager.**
```python
from contextlib import contextmanager
import time

@contextmanager
def timer(label):
    start = time.perf_counter()
    try:
        yield
    finally:
        print(label, time.perf_counter() - start)
```
The class version defines `__enter__` and `__exit__`.

### 10. OOP in Python
**Q: What is the MRO?**
The Method Resolution Order is the sequence of classes Python searches for an attribute, computed with C3 linearisation. See it with `Class.__mro__`. It guarantees each class appears once and children come before parents.

**Q: How does `super()` work with multiple inheritance?**
`super()` does not mean "the parent"; it means "the next class in the MRO". Used consistently with cooperative methods, each class calls `super().method()` and every class in the chain runs once.

### 11. Dunder methods
**Q: Why define `__hash__` when you define `__eq__`?**
Objects that compare equal must have equal hashes, or sets and dicts misbehave. Defining `__eq__` alone sets `__hash__` to `None` (unhashable). Hash on the same immutable fields that equality uses.

### 12. Static, class and property methods
**Q: When use a classmethod as an alternate constructor?**
When there are several ways to build an object, for example `User.from_json(text)` or `Date.today()`. It receives the class (`cls`), so subclasses get instances of themselves. A `staticmethod` gets neither `self` nor `cls`; a `property` exposes a method as an attribute.

### 13. Exceptions
**Q: Difference between `else` and `finally`?**
`else` runs only if the `try` block raised nothing; `finally` always runs, whether or not there was an exception or a `return`. Use `finally` for cleanup and `else` for code that should not be covered by the `except`.

**Q: Why not a bare `except:`?**
It catches everything, including `KeyboardInterrupt` and `SystemExit`, and hides bugs. Catch specific exceptions, or at least `except Exception`, and log or re-raise.

### 14. Memory management
**Q: What is a reference cycle?**
Objects that reference each other (a points to b, b points to a), so their reference counts never reach zero. CPython's cyclic garbage collector finds and frees them periodically.

**Q: What does `del` actually do?**
It removes a name binding and decrements the object's reference count. The object is freed only when the count reaches zero; `del` does not directly delete the object.

### 15. Shallow vs deep copy
**Q: What happens when you copy a nested list with `[:]`?**
You get a shallow copy: a new outer list whose items are the same inner list objects. Changing an inner list shows up in both. Use `copy.deepcopy` for independent copies.

### 16. `is` vs `==`
**Q: Why can `a is b` be True for small ints but not large ones?**
`==` compares values; `is` compares identity (same object). CPython caches small ints (-5 to 256) and may intern some strings, so equal values can be the same object, but this is an implementation detail. Use `is` only for `None`, `True` and `False`.

### 17. The GIL
**Q: Do threads speed up CPU-bound code?**
No. The Global Interpreter Lock lets one thread run Python bytecode at a time, so CPU-bound threads take turns. Threads do help I/O-bound work because the GIL is released while waiting.

**Q: When use `multiprocessing`?**
For CPU-bound work: each process has its own interpreter and GIL, so it can use multiple cores, at the cost of memory and serialising data between processes. Newer Python versions also offer an experimental free-threaded build.

### 18. `asyncio`
**Q: Threads vs asyncio?**
Threads are pre-emptively scheduled by the OS and need locks for shared state. `asyncio` runs many tasks on one thread, switching only at `await`, which is cheaper and scales to thousands of connections, but all code in the path must be async-friendly.

**Q: What blocks an event loop?**
Any long synchronous call: CPU-heavy work, `time.sleep`, a blocking HTTP or database driver. Use `await asyncio.sleep`, async libraries, or `run_in_executor` for blocking code.

### 19. Modules, packages, virtual envs
**Q: What does `if __name__ == "__main__"` do?**
It runs code only when the file is executed directly, not when it is imported, because `__name__` is `"__main__"` only in the first case.

**Q: How do you manage dependencies?**
Create a virtual environment (`python -m venv .venv`) per project, pin versions in `requirements.txt` or `pyproject.toml`, and install with `pip`. This avoids conflicts between projects.

### 20. Type hints and testing
**Q: What are dataclasses good for?**
They generate `__init__`, `__repr__` and `__eq__` for classes that mainly hold data, with less boilerplate. Options like `frozen=True` (immutable, hashable) and `field(default_factory=list)` cover common needs.

**Q: How do you mock an external API call in a test?**
Patch the function where it is used: `with patch("app.client.requests.get") as get: get.return_value.json.return_value = {...}`, or use a fixture, so tests are fast and deterministic. Assert both the result and that the mock was called with the right arguments.
