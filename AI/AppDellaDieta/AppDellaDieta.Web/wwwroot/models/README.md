# Modello di riconoscimento dei piatti

`food101-convnext-tiny-q.onnx`: ConvNeXt-Tiny fine-tuned on Food-101 (101 dishes), INT8 quantized ONNX,
from https://huggingface.co/juan1211/pratos-convnext-tiny-food101 (`onnx/model_quantized.onnx`),
licensed Apache-2.0. Base model: facebook/convnext-tiny-224. Dataset: ethz/food101.

Measured here on 1000 random Food-101 validation photos with the browser's preprocessing
(shortest edge 256, centre crop 224, ImageNet mean/std): top-1 83.9%, top-5 97.1%.

Output order (101 classes) is the order of `Dishes.All` in AppDellaDieta.Core.

Runtime: onnxruntime-web 1.22.0 (MIT), in ../lib/ort.
