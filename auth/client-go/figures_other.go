//go:build !darwin && !linux && !windows

package main

import "context"

const hasFigures = false

func readFigures(context.Context) (Figures, error) { return Figures{}, errNoFigures }
