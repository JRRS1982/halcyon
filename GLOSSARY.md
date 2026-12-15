# Glossary

What the words in Halcyon's code and docs mean.

## Categorisation

What a transaction's category cell holds. It is always in one of four states:

- **None**: no category and no transfer. It may remember when the AI last found no category that fits.
- **Pencilled**: a suggested category the user has not approved yet, suggested by their own filing history (memory) or by the AI.
- **Approved**: a category the user chose or approved. It remembers whether the AI suggested it first.
- **Transfer**: money moved to or from another of the user's accounts, so it has no category.

A categorisation belongs to one transaction. The `Category` it may point at is shared by every transaction filed under it, and choosing or approving a categorisation never changes it.

It is stored across five `Transaction` columns, and `src/lib/transactions/categorisation.ts` turns a state into those columns and back. The user's writes set four of them and leave `aiNoFitAt` to the AI. Three writes change one column directly instead: approving (`approvalWrite`), merging or deleting an account (which repoints or clears `transferAccountId`), and merging categories (which repoints `categoryId`).
