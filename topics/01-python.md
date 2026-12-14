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
