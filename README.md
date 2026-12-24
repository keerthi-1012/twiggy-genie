## Evaluation Results

Our model improves overall accuracy by **+4.2 points** over the matched baseline while cutting median latency by **18%** on the held-out test split (`v1.2`, evaluated December 2026).

### Summary Metrics

| Model / Variant | Dataset A (Acc ↑) | Dataset B (F1 ↑) | Latency p50 (ms ↓) | Notes |
| --- | :---: | :---: | :---: | --- |
| Baseline (`base-v1`) | 78.4 | 74.1 | 142 | Matched compute & data budget |
| Ablation (no reranker) | 80.9 | 76.5 | 109 | Faster, drops on multi-hop items |
| **Proposed (`ours-v1.2`)** | **82.6** | **78.8** | **116** | Best accuracy-latency trade-off |

### Evaluation Setup
- **Data split:** Held-out test set (`n = 2,000`), deduplicated against training data.
- **Protocol:** Fixed seed (`42`), temperature `0.0`, single-run greedy decoding across all models.
- **Hardware:** 1x A100 (80 GB), batch size `16`, FP16 precision.
- **Reproduce:**
  ```bash
  python scripts/eval.py --config configs/eval_v1_2.yaml --output results/summary.json
  ```

### Key Findings & Limitations
- **Biggest gains:** Multi-step queries improved by **+6.1 points** after adding the reranker stage.
- **Known gaps:** Performance still trails on noisy OCR inputs and long contexts above 16k tokens.
- **Full artifacts:** Per-example predictions and error slices live in `results/eval_v1_2/`.
