# Photo accuracy evidence (web-research subagent for ai-pipeline, 2026-12-21; not re-verified by the lead)
SURE = number read in the source. UNVERIFIED = extracted by a tool. Most results are from older model generations.

## Meal photo to macros (MAPE = mean % error)
- 52 weighed plates, GPT-4o / Claude 3.5 Sonnet / Gemini 1.5 Pro: energy 36/36/64%, protein 61/62/110%. SURE. https://pmc.ncbi.nlm.nih.gov/articles/PMC12513282/
- Controlled-feeding meals, Claude 3.7 Sonnet / GPT-4.1 / GPT-4o / Gemini 2.5 Pro: energy 24/23/24/34%, protein 36/33/31/40%. SURE. https://arxiv.org/abs/2507.07048
- Large portions are underestimated (actual 798 g, estimated 530 g). SURE. https://pmc.ncbi.nlm.nih.gov/articles/PMC11858203/
- Typed ingredient amounts help most: energy error 31% to 14% (GPT-5). UNVERIFIED. https://pmc.ncbi.nlm.nih.gov/articles/PMC12655113/
- Model names items + database lookup vs direct numbers: split result, tested only on open models; database fit to the cuisine matters. SURE. https://arxiv.org/abs/2607.12911
- Extra angles: no benefit. SURE. https://www.nature.com/articles/s41598-026-58755-w

## Ingredient and fridge photos: no published test on real fridges was found; all proxy evidence
- Single packaged products (brand and variety right): GPT-4.1 98.5% on clean photos, 74.9% on poor ones; Gemini 2.5 Flash 95.7/71.7%. SURE. https://arxiv.org/abs/2511.08917
- Grocery shelf with the product list supplied: about .83 precision / .82 recall for finding missing products. SURE. https://arxiv.org/abs/2612.00863
- Clutter, "is X visible?": one model says yes to most absent items (98% found, 24% correctly denied), another 75/87%. SURE. https://arxiv.org/abs/2612.12120
- Exact counts right 15-20% (mixed real images). SURE. https://openaccess.thecvf.com/content/CVPR2026/papers/Rong_UNICBench_UNIfied_Counting_Benchmark_for_MLLM_CVPR_2026_paper.pdf
- Unique objects across two photos when each shows something new: 19-50% right. SURE. https://arxiv.org/abs/2610.38926
Not covered: store brands, opaque containers, leftovers, invented items in free listing, Claude 5.x on these tasks.
