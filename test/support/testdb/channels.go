package testdb

import (
	"context"
	"github.com/jackc/pgx/v5/pgxpool"
	"os"
	"testing"
)

func Channels(t *testing.T) *pgxpool.Pool {
	t.Helper()
	url := os.Getenv("TASKFLOW_CHANNEL_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("run scripts/test_integration.py")
	}
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil || cfg.ConnConfig.Database != "taskflow_lesson49_test" {
		t.Fatal("requires isolated lesson49 database")
	}
	Verify(t, cfg)
	pool, err := pgxpool.NewWithConfig(context.Background(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool
}
