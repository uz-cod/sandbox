# Modelli di riconoscimento del cibo

Eseguiti nel browser con onnxruntime-web 1.22.0 (MIT, in ../lib/ort). Niente server: la foto resta sul dispositivo.

## food101-convnext-tiny-q.onnx — i 101 piatti di Food-101
ConvNeXt-Tiny fine-tuned on Food-101, INT8 quantized ONNX, from
https://huggingface.co/juan1211/pratos-convnext-tiny-food101 (`onnx/model_quantized.onnx`), Apache-2.0.
Base model facebook/convnext-tiny-224, dataset ethz/food101. Preprocessing: shortest edge 256, centre crop 224, ImageNet mean/std.
Output order = `Dishes.All` in AppDellaDieta.Core.

## tinyclip-vit40m-vision-q.onnx + clip-text-embeddings.f32 — i cibi di tutti i giorni
Image encoder of TinyCLIP-ViT-40M-32-Text-19M-LAION400M (Microsoft, MIT,
https://huggingface.co/wkcn/TinyCLIP-ViT-40M-32-Text-19M-LAION400M), extracted from the ONNX export
https://huggingface.co/onnx-community/TinyCLIP-ViT-40M-32-Text-19M-LAION400M-ONNX (`onnx/model.onnx`, subgraph
pixel_values -> image_embeds) and quantized to UINT8 weights with onnxruntime `quantize_dynamic`.
Preprocessing: shortest edge 224, centre crop 224, CLIP mean/std.

`clip-text-embeddings.f32`: 161 x 512 little-endian float32, L2-normalised text embeddings computed offline with the
same model's text tower: the 101 Food-101 dishes ("a photo of {dish}, a type of food.", "a plate of {dish}.") followed
by the 60 `Dishes.Extras` (several English prompts each, averaged). Zero-shot score = softmax(100 * text . image).
The app requests it as `clip-text-embeddings.f32?n=<labels>`, so a new label list is fetched again without the models.

## Misure (fatte qui)
- Food-101, 1000 foto di validazione: ConvNeXt top-1 83.9%, top-5 97.1%.
- Combinazione (CLIP prende il posto solo se il suo primo risultato è un alimento "extra" e gli extra sommano > 70%),
  su 300 foto reali di Kaludi/food-category-classification-v2.0 e 500 di Food-101:
  pane riconosciuto 84%, frutta 96%, latticini -> latte/formaggio/yogurt 88%; riso -> riso in bianco, noodles -> pasta,
  fritti -> bastoncini, dolci -> biscotti quando CLIP è sicuro.
  Con i dolci di Natale (10 voci in più): ~1.5% dei piatti Food-101 presi per errore (es. torta di mele -> panettone),
  pane 76%. Mancano foto reali di panettone/pandoro per misurarli: se sbaglia, "Non è questo?" li trova.
  Lenticchie, ceci, cotechino/zampone (4 voci): nessun piatto Food-101 in più preso per errore.
  ("Zampone" da solo attirava foto a caso: CLIP non conosce la parola, quindi è una voce unica con il cotechino,
  descritta per come appare.)
  Prima dei dolci di Natale: piatti Food-101 presi per errore ~1% (più le pizze intere viste come "trancio di pizza", che va bene lo stesso).
