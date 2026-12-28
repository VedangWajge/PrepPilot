"""AI providers that make a network call (spec 10.1).

Kept apart from `app/ai/`, which has no network code (a test enforces that). A provider here
is added on purpose, behind its own gate: the Gemini adapter is off until the owner has stored
a key and a model name and recorded that they checked Google's current data-use terms
(decision C1).
"""
