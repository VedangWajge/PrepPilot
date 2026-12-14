# 9. Frontend: JavaScript, React and TypeScript

**Why they'll ask:** Full-stack roles test JavaScript fundamentals and React reasoning.

| # | Topic | Must-know points | Expected questions |
|---|---|---|---|
| 1 | `var`, `let`, `const` | Scope, hoisting, temporal dead zone | What does hoisting do to each? |
| 2 | Closures | Functions remember their scope | Write a counter using a closure. |
| 3 | `this` and arrow functions | Binding rules | How does `this` differ in arrow functions? |
| 4 | Prototypes and classes | Prototype chain | How does inheritance work in JavaScript? |
| 5 | Event loop | Call stack, microtasks, macrotasks | What is the output order of `setTimeout` vs a Promise? |
| 6 | Promises and `async/await` | States, chaining, error handling | `Promise.all` vs `allSettled`? How do you handle errors? |
| 7 | Equality and types | `==` vs `===`, truthy/falsy, `typeof` | Why is `[] == false` true? |
| 8 | Array and object methods | map, filter, reduce, spread, destructuring | Implement `map` or `reduce` yourself. |
| 9 | Debounce and throttle | Rate-limiting calls | Write a debounce function. |
| 10 | DOM and event delegation | Bubbling vs capturing | Why attach one listener to the parent? |
| 11 | Browser storage | localStorage, sessionStorage, cookies | Where store a token and why? |
| 12 | React rendering | Virtual DOM, reconciliation, keys | Why do list items need stable keys? |
| 13 | Props and state | One-way data flow, lifting state | Props vs state? When lift state up? |
| 14 | `useState` and `useEffect` | Dependency array, cleanup | Why does an effect run twice in dev? Stale closure bugs? |
| 15 | `useMemo`, `useCallback`, `memo` | When memoisation helps | When does optimising make things worse? |
| 16 | `useRef` and `useContext` | Mutable refs, context | When use refs? Context vs prop drilling? |
| 17 | State management | Context, Redux, Zustand | When do you need a state library? |
| 18 | Forms and data fetching | Controlled inputs, loading/error states | Controlled vs uncontrolled components? |
| 19 | TypeScript basics | Types, interfaces, generics, unions | `type` vs `interface`? What is `unknown` vs `any`? |
| 20 | Web performance and accessibility | Code splitting, lazy loading, semantic HTML | How do you make a page load faster? What is ARIA for? |

## Answers

### 1. `var`, `let`, `const`
**Q: What does hoisting do to each?**
All three declarations are hoisted, but `var` is initialised as `undefined` and is function-scoped, so using it early gives `undefined`. `let` and `const` are block-scoped and sit in the temporal dead zone until their declaration, so using them early throws a `ReferenceError`. `const` prevents reassignment, not mutation of objects.

### 2. Closures
**Q: Write a counter using a closure.**
```javascript
function makeCounter() {
  let count = 0;
  return () => ++count;
}
const next = makeCounter();
next(); // 1
next(); // 2
```
The inner function keeps access to `count` after `makeCounter` has returned, and `count` is private.

### 3. `this` and arrow functions
**Q: How does `this` differ in arrow functions?**
In regular functions `this` depends on how the function is called (method call, `new`, `call/apply/bind`, or undefined/global otherwise). Arrow functions have no own `this`; they use the `this` of the surrounding scope, which makes them good for callbacks but unsuitable as object methods or constructors.

### 4. Prototypes and classes
**Q: How does inheritance work in JavaScript?**
Objects have a prototype link; when a property is not found on the object, the engine looks up the prototype chain. `class` syntax is sugar over prototypes: `extends` sets the prototype chain and `super()` calls the parent constructor.

### 5. Event loop
**Q: What is the output order of `setTimeout` vs a Promise?**
The call stack runs synchronous code first; then all microtasks (Promise callbacks, `queueMicrotask`) run; then one macrotask (`setTimeout`, I/O) at a time. So `setTimeout(..., 0)` logs after `Promise.resolve().then(...)`: sync code, then promises, then timers.

### 6. Promises and `async/await`
**Q: `Promise.all` vs `allSettled`?**
`Promise.all` resolves with all results but rejects immediately if any promise rejects. `allSettled` always waits for all and reports each outcome (`fulfilled` or `rejected`). `race` settles with the first one, `any` with the first success.

**Q: How do you handle errors?**
Use `try/catch` around `await`, or `.catch()` on a chain, and never leave a rejected promise unhandled. `async` functions always return a promise.

### 7. Equality and types
**Q: Why is `[] == false` true?**
`==` coerces types: `false` becomes `0`, the array becomes the string `""` and then `0`, so `0 == 0`. `===` does no coercion and is safer. Falsy values are `false`, `0`, `""`, `null`, `undefined`, `NaN`; an empty array is truthy but loosely equals `false`.

### 8. Array and object methods
**Q: Implement `map` or `reduce` yourself.**
```javascript
Array.prototype.myMap = function (fn) {
  const out = [];
  for (let i = 0; i < this.length; i++) out.push(fn(this[i], i, this));
  return out;
};
```
`reduce` threads an accumulator through the array: `acc = fn(acc, item)`. Know spread (`{...a, b: 1}`) and destructuring for immutable updates.

### 9. Debounce and throttle
**Q: Write a debounce function.**
```javascript
function debounce(fn, wait) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}
```
Debounce runs after calls stop (search-as-you-type); throttle runs at most once per interval (scroll handlers).

### 10. DOM and event delegation
**Q: Why attach one listener to the parent?**
Events bubble up, so a single listener on the parent can handle clicks for many children (and for children added later), using `event.target`. It saves memory and simplifies code. Capturing is the opposite phase, going down from the root.

### 11. Browser storage
**Q: Where store a token and why?**
`localStorage` is readable by any script on the page, so an XSS attack can steal it. An `HttpOnly`, `Secure`, `SameSite` cookie cannot be read by JavaScript, but needs CSRF protection. `sessionStorage` lasts for the tab only; cookies are sent automatically with requests.

### 12. React rendering
**Q: Why do list items need stable keys?**
React uses keys to match elements between renders during reconciliation. Stable unique keys (ids, not array indexes for reorderable lists) let it update, move or remove the right items and keep their state; bad keys cause wrong state or wasted re-renders. The virtual DOM is a lightweight copy that React diffs to apply minimal real DOM changes.

### 13. Props and state
**Q: Props vs state?**
Props are inputs passed down from a parent and are read-only; state is data a component owns and can change, triggering a re-render. Data flows one way (down).

**Q: When lift state up?**
When two sibling components need the same data: move it to their closest common parent and pass it down with callbacks to change it.

### 14. `useState` and `useEffect`
**Q: Why does an effect run twice in dev?**
In development, React Strict Mode intentionally mounts, unmounts and remounts components to reveal effects that lack proper cleanup. It does not happen in production.

**Q: Stale closure bugs?**
An effect or callback captures the values from the render where it was created; if a value is missing from the dependency array, the function keeps using an old value. List all dependencies, use the functional update form (`setCount(c => c + 1)`), and return a cleanup function for subscriptions and timers.

### 15. `useMemo`, `useCallback`, `memo`
**Q: When does optimising make things worse?**
Memoisation costs memory and comparison work, so using it everywhere adds complexity for no gain. Use it for expensive calculations, or to keep props stable for memoised children (`React.memo`); measure first with the profiler.

### 16. `useRef` and `useContext`
**Q: When use refs?**
For values that persist across renders without causing re-renders (timers, previous values) and for direct DOM access (focus, scroll, measure).

**Q: Context vs prop drilling?**
Context shares values (theme, current user) with deep descendants without passing props through every level; but every consumer re-renders when the value changes, so keep context for slowly changing data.

### 17. State management
**Q: When do you need a state library?**
When many distant components share and update the same state, or logic like caching and syncing with the server becomes complex. Start with local state and context; use Redux or Zustand for complex client state, and a data-fetching library (React Query) for server state.

### 18. Forms and data fetching
**Q: Controlled vs uncontrolled components?**
A controlled input's value lives in React state (`value` + `onChange`), giving full control for validation. An uncontrolled input keeps its value in the DOM and you read it through a ref or on submit; simpler for basic forms. Always handle loading, error and empty states when fetching.

### 19. TypeScript basics
**Q: `type` vs `interface`?**
Both describe shapes. Interfaces can be extended and merged (declaration merging) and suit object contracts; types can also express unions, intersections and mapped types. Pick one convention per codebase.

**Q: What is `unknown` vs `any`?**
`any` turns off type checking. `unknown` is the safe counterpart: you must narrow it (`typeof`, type guards) before using it. Also know generics (`function id<T>(x: T): T`) and union types.

### 20. Web performance and accessibility
**Q: How do you make a page load faster?**
Reduce and compress what is sent (minify, gzip/brotli, optimise images, modern formats), code-split and lazy-load routes, cache with a CDN, defer non-critical scripts, and measure with Lighthouse and Core Web Vitals (LCP, CLS, INP).

**Q: What is ARIA for?**
ARIA attributes add accessibility information (roles, labels, states) for assistive technologies where plain HTML cannot express it. The first rule: use semantic HTML (`button`, `nav`, `label`) before adding ARIA, and make everything keyboard accessible.
