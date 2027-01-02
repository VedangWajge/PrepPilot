# The software development cycle when an AI writes the first draft

*A fresher's notes on a workflow that kept me in charge.*

## The diagram stops matching reality

In college the software development life cycle was a neat loop: requirements, design, implementation, testing, deployment, maintenance. You draw it on an exam paper and you move on.

Then I started building a real project with an AI coding assistant, and the boxes blurred. The AI can write a feature in minutes, so "implementation" stopped being the slow step. The slow steps became the ones I used to rush: deciding what to build, and checking what came back.

So I wrote down a working version of the cycle for this kind of work. I don't claim it is the right one. It's the one that kept the project under control.

## The six steps

### 1. Write the intent first
One file, `INTENT.md`, says what the project is for, what the constraints are, and which questions are still open. It has a decision log: each time I change my mind, I write the date and the reason.

This matters more with an AI than with a human teammate. An assistant will happily build the wrong thing quickly, so the document has to be the source of truth, not the chat.

One rule I added: the assistant can't build anything marked *Proposed* until I approve it.

### 2. Plan before code
For anything that touches several files, the assistant explains its plan first. I read it and say yes or no. Many times a "no, smaller" saved me from a big diff I didn't want.

### 3. One branch per task
Every task gets its own branch off the latest `main`, with a name like `feat/sharing` or `fix/admin-email`. The assistant never commits to `main`. Small branches keep every diff readable.

### 4. Tests and lint before every push
Lint and tests must pass. The rule I like most: *if a test fails, fix the code, not the test.* Without that rule, it is tempting for anyone, human or AI, to make the red turn green by weakening the check.

### 5. A pull request that admits what wasn't tested
Every PR has four parts: a summary, the changes, the testing (commands and results), and notes for review. The testing section must also list what was *not* tested. That last part is the most useful line in the whole PR.

### 6. A human merges
The assistant is not allowed to merge, approve, or turn on auto-merge. I read the diff and press the button. If something is wrong, it is my call.

## What changed for me

- I spend more time reading than writing.
- Writing down the constraints became a real skill, not a chore.
- Security and privacy rules belong in the intent document, because the AI follows what it has read.

## Where it is weak

It needs discipline. If you skip the intent document, or merge without reading, you get fast, confident, wrong code. In the next post I'll show a real project I built this way, including the mistakes.

*If you use AI to code, what step would you add or remove? I'm a fresher, and I'd like to hear from people who have done this longer.*
