package varkyro

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"math"
	"strconv"
	"strings"
	"time"
)

func ComputeWebhookSignature(secret, timestamp string, payload []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(timestamp))
	mac.Write([]byte("."))
	mac.Write(payload)
	return hex.EncodeToString(mac.Sum(nil))
}

func VerifyWebhookSignature(secret, timestampHeader, signatureHeader string, payload []byte, toleranceSeconds int64) bool {
	if secret == "" || signatureHeader == "" {
		return false
	}
	if toleranceSeconds > 0 {
		ts, err := strconv.ParseInt(strings.TrimSpace(timestampHeader), 10, 64)
		if err != nil {
			return false
		}
		if math.Abs(float64(time.Now().Unix()-ts)) > float64(toleranceSeconds) {
			return false
		}
	}

	cleanSig := strings.TrimSpace(signatureHeader)
	cleanSig = strings.TrimPrefix(cleanSig, "v1=")
	cleanSig = strings.TrimPrefix(cleanSig, "sha256=")

	expected := ComputeWebhookSignature(secret, timestampHeader, payload)
	a, errA := hex.DecodeString(cleanSig)
	b, errB := hex.DecodeString(expected)
	if errA != nil || errB != nil || len(a) != len(b) {
		return false
	}
	return hmac.Equal(a, b)
}
