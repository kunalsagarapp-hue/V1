# frozen_string_literal: true

require 'openssl'

module Varkyro
  module WebhookVerifier
    def self.sign(raw_body, secret)
      "v1=#{OpenSSL::HMAC.hexdigest('SHA256', secret.to_s, raw_body.to_s)}"
    end

    def self.verify(raw_body, signature_header, secret)
      return false if raw_body.to_s.empty? || signature_header.to_s.empty? || secret.to_s.empty?

      expected = sign(raw_body, secret)
      actual = signature_header.to_s.strip
      return false unless expected.bytesize == actual.bytesize

      OpenSSL.fixed_length_secure_compare(expected, actual)
    end
  end
end
