# 6. Project: RV Foods, a live full-stack e-commerce catalog

**Why they'll ask:** It's live and "used by real customers", so expect "show me" and "what broke in production?". Also your best React/TypeScript evidence.

**Have ready before the interview:** the live link open, the architecture in one sentence, roughly how many users or orders it has, and one bug real users hit.

| # | Topic | Expected questions |
|---|---|---|
| 1 | Architecture overview | Walk me through the stack. Why React + Express + MongoDB rather than Next.js or a no-code shop? |
| 2 | React rendering | What triggers a re-render? Reconciliation and keys: why are index keys a problem? |
| 3 | React hooks | `useEffect` dependency array pitfalls; `useMemo` vs. `useCallback`; rules of hooks. |
| 4 | State management with Zustand | Why Zustand over Redux or Context? How does Zustand avoid unnecessary re-renders (selectors)? |
| 5 | Cart state | Where does cart state live? Persisting it across reloads (localStorage middleware). |
| 6 | TypeScript fundamentals | `interface` vs. `type`; generics; `unknown` vs. `any`; narrowing. |
| 7 | Zod validation | Why validate at runtime when you already have TS types? `z.infer`. Sharing schemas between client and server. |
| 8 | JWT authentication | JWT structure (header.payload.signature). Where do you store it: localStorage or httpOnly cookie, and why? |
| 9 | Token expiry & refresh | Access/refresh token flow; logging a user out when JWTs are stateless. |
| 10 | Helmet | Which headers does Helmet set? What do CSP and X-Frame-Options protect against? |
| 11 | Rate limiting | How did you configure express-rate-limit? Fixed window vs. sliding window vs. token bucket. Limiting per IP vs. per user. |
| 12 | CORS | What is CORS and why does the browser enforce it? Preflight requests. |
| 13 | Image storage with Cloudinary | Why not store images in MongoDB? Signed uploads, transformations, CDN delivery. |
| 14 | WhatsApp ordering | How does one-tap WhatsApp ordering work (wa.me deep links with a pre-filled message)? Trade-offs vs. an in-app checkout. |
| 15 | QR payments | How do UPI QR codes work? How does the shop confirm payment without a gateway? |
| 16 | Deployment on Render | How is it deployed? Cold starts on the free tier: how do they affect users? Env vars. |
| 17 | Performance | Lighthouse score; code splitting; lazy-loading images; bundle size. |
| 18 | SEO for an SPA | Why is a client-rendered React app hard for SEO? SSR/SSG alternatives. |
| 19 | Real users, real bugs | One bug customers reported and how you fixed it. How do you get feedback? |
| 20 | If you rebuilt it | What would you change with hindsight? Testing, admin panel, payments gateway, analytics. |
