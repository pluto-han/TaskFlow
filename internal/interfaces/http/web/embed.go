package interfaceshttpweb

import (
	"embed"
	"io/fs"
)

//go:embed all:dist
var embedded embed.FS

// DistFS returns the embedded frontend build directory when index.html is present,
// or nil in API-only / local development builds.
func DistFS() fs.FS {
	sub, err := fs.Sub(embedded, "dist")
	if err != nil {
		return nil
	}
	f, err := sub.Open("index.html")
	if err != nil {
		return nil
	}
	_ = f.Close()
	return sub
}
