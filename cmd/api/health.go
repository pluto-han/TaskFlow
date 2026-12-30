package main

import (
	"net"
	"net/http"
	"os"
	"time"
)

// In-container probe; loopback is explicitly trusted by the local stack.
func healthy() bool {
	port := "9090"
	if addr := os.Getenv("TASKFLOW_HTTP_ADDR"); addr != "" {
		if _, p, err := net.SplitHostPort(addr); err == nil && p != "" {
			port = p
		}
	}
	client := &http.Client{Timeout: 2 * time.Second}
	req, err := http.NewRequest("GET", "http://127.0.0.1:"+port+"/health/ready", nil)
	if err != nil {
		return false
	}
	req.Header.Set("X-Forwarded-Proto", "https")
	response, err := client.Do(req)
	if err != nil {
		return false
	}
	defer response.Body.Close()
	return response.StatusCode == 200
}
