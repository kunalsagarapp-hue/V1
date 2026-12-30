# Varkyro Ruby SDK

Official Ruby 3.0+ client for the Varkyro Email Infrastructure API v1 (zero external gem dependencies).

## Quick Start

```ruby
require_relative 'lib/varkyro'

client = Varkyro::Client.new(api_key: ENV.fetch('VARKYRO_API_KEY'), base_url: 'https://varkyro.com')

sent = client.send_email(
  from: 'Varkyro <auth@yourdomain.com>',
  to: 'user@example.com',
  subject: 'Welcome to Varkyro',
  html: '<p>Hello from Ruby!</p>'
)

batch = client.send_batch([
  { from: 'ops@yourdomain.com', to: 'a@example.com', subject: 'Receipt' },
  { from: 'ops@yourdomain.com', to: 'b@example.com', subject: 'Digest' }
])

valid = Varkyro::WebhookVerifier.verify(raw_body, sig_header, ENV.fetch('VARKYRO_WEBHOOK_SECRET'))
```

## Verification Status

Requires Ruby 3.0+. Run smoke test: `ruby test/varkyro_test.rb`
