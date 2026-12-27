package domaingraph

import (
	"errors"
	"strings"
)

const digits = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
const minimum = "A00000000000000000000000000"
const MaxSortKeyLength = 64

var ErrSortKey = errors.New("invalid or exhausted sort key")

func NeedsRebalance(key string) bool { return len(key) >= MaxSortKeyLength-1 }

func integerSize(h byte) int {
	switch {
	case h >= 'a' && h <= 'z':
		return int(h-'a') + 2
	case h >= 'A' && h <= 'Z':
		return int('Z'-h) + 2
	}
	return 0
}

func ValidateSortKey(s string) error {
	if s == "" || len(s) > MaxSortKeyLength || s == minimum {
		return ErrSortKey
	}
	n := integerSize(s[0])
	if n == 0 || len(s) < n || len(s) > n && strings.HasSuffix(s, "0") {
		return ErrSortKey
	}
	for i := 1; i < len(s); i++ {
		if strings.IndexByte(digits, s[i]) < 0 {
			return ErrSortKey
		}
	}
	return nil
}

// Adjacent integer keys change width at each letter boundary.
func adjacent(integer string, delta int) string {
	data := []byte(integer)
	for i := len(data) - 1; i > 0; i-- {
		n := strings.IndexByte(digits, data[i]) + delta
		data[i] = digits[(n+62)%62]
		if n >= 0 && n < 62 {
			return string(data)
		}
	}
	h := byte(int(data[0]) + delta)
	if h == 'Z'+1 {
		h = 'a'
	} else if h == 'a'-1 {
		h = 'Z'
	}
	size := integerSize(h)
	if size == 0 {
		return ""
	}
	fill := "0"
	if delta < 0 {
		fill = "z"
	}
	return string(h) + strings.Repeat(fill, size-1)
}

// Fractions are implicitly padded on the right with zeroes.
func midpoint(a, b string) string {
	if b != "" {
		i := 0
		for i < len(b) && (i < len(a) && a[i] == b[i] || i >= len(a) && b[i] == '0') {
			i++
		}
		if i > 0 {
			return b[:i] + midpoint(a[min(i, len(a)):], b[i:])
		}
	}
	lo, hi := 0, 62
	if a != "" {
		lo = strings.IndexByte(digits, a[0])
	}
	if b != "" {
		hi = strings.IndexByte(digits, b[0])
	}
	if hi-lo > 1 {
		return string(digits[(hi+lo+1)/2])
	}
	if len(b) > 1 {
		return b[:1]
	}
	return string(digits[lo]) + midpoint(a[min(1, len(a)):], "")
}

func SortKeyAfter(a string) (string, error) { return SortKeyBetween(a, "") }

func SortKeyBefore(b string) (string, error) { return SortKeyBetween("", b) }

// Empty bounds denote unbounded ends.
func SortKeyBetween(a, b string) (string, error) {
	if a != "" && ValidateSortKey(a) != nil || b != "" && (ValidateSortKey(b) != nil || a >= b) {
		return "", ErrSortKey
	}
	key := "a0"
	if a == "" && b != "" {
		ib := b[:integerSize(b[0])]
		switch {
		case ib == minimum:
			key = ib + midpoint("", b[len(ib):])
		case ib < b:
			key = ib
		default:
			key = adjacent(ib, -1)
		}
	} else if a != "" {
		ia := a[:integerSize(a[0])]
		if b != "" && strings.HasPrefix(b, ia) {
			key = ia + midpoint(a[len(ia):], b[len(ia):])
		} else {
			key = adjacent(ia, 1)
			if key == "" || b != "" && key >= b {
				key = ia + midpoint(a[len(ia):], "")
			}
		}
	}
	if ValidateSortKey(key) != nil {
		return "", ErrSortKey
	}
	return key, nil
}
