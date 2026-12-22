"""The AI subsystem (spec 10): context, masking, prompts, providers and the checks on a draft.

Nothing in this package calls the network on its own. A provider is called only after the owner
has previewed and approved one request (spec 10.4), and the Claude hand-off never calls anything:
it hands the owner a masked prompt to paste by hand.
"""
