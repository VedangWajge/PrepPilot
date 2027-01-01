Most of us learn the software development cycle as a diagram: requirements, design, code, test, deploy. Then we start using AI to write code and the diagram quietly falls apart.

I'm a fresher, and I've been trying to work out what the cycle looks like when an AI writes most of the first draft. I landed on a version that worked for me on a real project. Here it is in six steps:

1. Write the intent first. One document says what the project is for, what it must never do, and what is still undecided. The AI is not allowed to build anything marked "proposed" until I sign off.
2. Plan before code. For any change that touches several files, the AI explains the plan and I say go or no-go.
3. One branch per task. Small, focused, easy to read.
4. Tests and lint must pass before anything is pushed. If a test fails, fix the code, not the test.
5. The AI opens a pull request with a summary, what changed, what was tested, and what was not.
6. I review and merge. The AI is never allowed to merge its own work.

What surprised me: the AI made me better at the boring parts of engineering. Writing the intent, stating the risks and reading every diff took more of my time than typing code ever did.

It's not magic. I'll share where it went wrong in the next post.

What does your workflow look like when you code with AI? I'd like to steal good ideas.

#softwareengineering #ai #freshers #sdlc #buildinpublic
