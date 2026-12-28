"""The 15 statuses (spec 6.3) and the ones automation never changes (C6), matching Code.js."""

from __future__ import annotations

STATUSES = (
    "Wishlist", "Applied", "Referral Requested", "Assessment", "Assessment Submitted",
    "Shortlisted",
    "Interview Scheduled", "Technical Interview", "HR Interview", "On Hold", "Offer", "Accepted",
    "Rejected", "Withdrawn", "Ghosted",
)

# Never changed by automation: an email about one of these goes to review instead (Code.js LOCKED).
LOCKED = frozenset({
    "On Hold", "Technical Interview", "HR Interview", "Offer", "Accepted", "Withdrawn",
})
