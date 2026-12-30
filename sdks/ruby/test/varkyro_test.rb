# frozen_string_literal: true

require 'minitest/autorun'
require_relative '../lib/varkyro'

class VarkyroWebhookVerifierTest < Minitest::Test
  def test_verifies_valid_hmac_signature
    body = '{"event":"email.delivered","emailId":"eml_123"}'
    secret = 'whsec_test_secret'
    sig = Varkyro::WebhookVerifier.sign(body, secret)
    assert Varkyro::WebhookVerifier.verify(body, sig, secret)
    refute Varkyro::WebhookVerifier.verify(body, 'v1=invalid', secret)
  end
end
