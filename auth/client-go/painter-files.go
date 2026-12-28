package main

// The files that may make pictures here, by size and SHA-256. They're the makers' own: the program and NVIDIA's libraries from one release at
// github.com/leejet/stable-diffusion.cpp, the models from Hugging Face. A person looks at a new version before its sums come in here.
//
//	program: sd-master-75c49f8-bin-win-cuda12-x64.zip and cudart-sd-bin-win-cu12-x64.zip of master-1339-75c49f8, without its server
//	FLUX.2:  leejet/FLUX.2-klein-4B-GGUF at 3b1f5a9d, Qwen/Qwen3-4B-GGUF at bc640142 and black-forest-labs/FLUX.2-small-decoder at a3efc24f
//	FLUX.3:  leejet/flux-3-image-klein-GGUF at 57dfa91d, Qwen/Qwen3-VL-4B-Instruct-GGUF at 1cd86afb and the same decoder
//
// The program's library for the processor is one of several, which it picks by itself, so all of them are here.

const (
	painterVersion = "stable-diffusion.cpp 1339" // master-1339-75c49f8
	programFolder  = "program"
	modelsFolder   = "models"
)

// The first is the one that is started. Variables for the tests alone.
var painterProgram = []painterFile{
	{"sd-cli.exe", 1988096, "ae0142a3fdf15b3b0865cf8577df3573a0aa572895fa93be32a403343ffdb6ac"},
	{"stable-diffusion.dll", 231481344, "5a83c067d671c427dc87ce4fcd0c738cd00e2b133371b80240c67533620b693e"},
	{"ggml.dll", 58368, "330c1f8c526dca498e5197242001a85d828391e8a26fc17b48667413f48426e6"},
	{"ggml-base.dll", 777216, "481274866aefed311c39fb63fff34b415e30fedd4ef647966990e77aac567583"},
	{"ggml-cuda.dll", 455563776, "a6486b8f303c8aaf1c3a78f3d1da085b9442921350a39e7e49736e51699bdf35"},
	{"ggml-cpu-haswell.dll", 1040896, "b7bad83736d6c96bb214db1612b67c8654d14c02200c33aee7d3490868cf0d53"},
	{"ggml-cpu-alderlake.dll", 1035264, "3d6de8197d375a4ea010944b822692d43f9c3f326b5d68642d7dafb80574a57d"},
	{"ggml-cpu-cannonlake.dll", 1085440, "781a138d04105f76adfadbe3d85d9cc654c43e4d113b5fe8839d288f814069be"},
	{"ggml-cpu-cascadelake.dll", 1086464, "ef564492cbc7551775ce5f0795baab3a6c547ede9e298bb98a699135f0669459"},
	{"ggml-cpu-icelake.dll", 1086464, "f5cd3709036a186264419931dec167a61abcfff5ceffed1bbc00b951c9cf4635"},
	{"ggml-cpu-sandybridge.dll", 1060352, "13dfaaaa1b7f8c285d8be5f5a81e2bfc352c7803159df90e8c079e7d59fe726c"},
	{"ggml-cpu-skylakex.dll", 1085440, "c04da891b0cdd32bbae3b47f90dd114ca9bdd147313441e920dd82f3b29010a8"},
	{"ggml-cpu-sse42.dll", 897024, "e69efb35a3de33ac7a0667735c2179373fa63f2cedebd30d36e8c9f86b99d4e9"},
	{"ggml-cpu-x64.dll", 897536, "fa6db9bca0565c70cc31b6d8c5739232f17068d8e3b8d2610d38b78e6ac1f296"},
	{"cublas64_12.dll", 113716224, "9513540e4ec4c51ee9e7304138c2cc255c29a8c181f9e80c38efa25738becd99"},
	{"cublasLt64_12.dll", 674667520, "b199d1ff892a81b7fd3d57ba1781549609b41500b36008fef326038393ad46c7"},
	{"cudart64_12.dll", 573952, "c2c9a9c22a9bcba90e261825968836787b331038047a26770cffb7a583c28344"},
}

// painterModel is one that a person can share here.
type painterModel struct {
	Name  string
	About string // for Settings
	Steps int
	Files []painterFile // what draws, what reads the words, and what turns the result into points, in this order
	Takes uint64        // of the card's memory before any picture, in bytes: see room()
	Boxes bool          // it was taught where things go (boxes.go)
}

var turnsToPoints = painterFile{"full_encoder_small_decoder.safetensors", 249519092, "ea4273f02d1fafbf8e1d1c2cf6018ed8748652eb0bf34f2dd91171f16f15ab62"}

var painterModels = []painterModel{
	{Name: "FLUX.2 klein 4B", About: "Quick", Steps: 4, Takes: 9 << 30, Files: []painterFile{
		{"flux-2-klein-4b-Q8_0.gguf", 4300629440, "0bba6951258ec8f92d51114a8fa13e66828297bfff58a738f52729b3ef66fa28"},
		{"Qwen3-4B-Q8_0.gguf", 4280404704, "8c2f07f26af9747e41988551106f149b03eb9b5cb6df636027b6bf6278473300"},
		turnsToPoints,
	}},
	{Name: "FLUX.3 Image Klein", About: "Slower, follows boxes you draw", Steps: 16, Takes: 11 << 30, Boxes: true, Files: []painterFile{
		{"flux3-image-klein-Q8_0.gguf", 6151716032, "8b71ffd749bcacbd50cc0acca4f2d31a044c94412743e1e780db99bf13f89752"},
		{"Qwen3VL-4B-Instruct-Q8_0.gguf", 4280406144, "054721f478bc5fa6beffb7f38eae575d45298f88cbb8d2f83ef675a727863eb1"},
		turnsToPoints,
	}},
}
