module hetu-client-mac

go 1.27

toolchain go1.27.5

require (
	github.com/ebitengine/purego v0.11.3
	hetu-client-front v0.0.0
)

replace hetu-client-front => ../client-front
