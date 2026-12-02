export const AVG_COST_HINT =
  "Average cost of the batches currently in stock, weighted by quantity. Each delivery is its own batch with its own cost, so this blends them. A sale is costed at the batch it sells from (earliest expiry first), not at this average.";

export const LAST_COST_HINT =
  "The cost of the most recent batch you received for this item, usually what you last paid. It can differ from the average cost on the product page, which blends the batches still in stock. If no batch has a cost yet, it falls back to that average. Shown for comparison only.";
