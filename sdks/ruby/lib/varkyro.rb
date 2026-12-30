# frozen_string_literal: true

require 'json'
require 'net/http'
require 'uri'
require_relative 'varkyro/webhook_verifier'

module Varkyro
  class Error < StandardError
    attr_reader :status_code

    def initialize(message, status_code: nil)
      super(message)
      @status_code = status_code
    end
  end

  class Client
    def initialize(api_key:, base_url: 'https://varkyro.com', timeout_seconds: 15)
      raise ArgumentError, 'Varkyro api_key is required' if api_key.to_s.strip.empty?

      @api_key = api_key.strip
      @base_url = base_url.chomp('/')
      @timeout_seconds = [timeout_seconds.to_i, 1].max
    end

    def send_email(payload)
      request('POST', '/api/v1/emails', payload)
    end

    def send_batch(emails)
      request('POST', '/api/v1/emails/batch', { emails: emails })
    end

    def list_emails(direction: 'sending')
      dir = direction == 'receiving' ? 'receiving' : 'sending'
      request('GET', "/api/v1/emails?direction=#{URI.encode_www_form_component(dir)}")
    end

    def list_domains
      request('GET', '/api/v1/domains')
    end

    def create_domain(payload)
      request('POST', '/api/v1/domains', payload)
    end

    def verify_domain(domain_id)
      request('POST', "/api/v1/domains/#{URI.encode_www_form_component(domain_id)}/verify", {})
    end

    def list_templates
      request('GET', '/api/v1/templates')
    end

    def list_webhooks
      request('GET', '/api/v1/webhooks')
    end

    def list_requests(limit: 50)
      clamped = [[limit.to_i, 1].max, 200].min
      request('GET', "/api/v1/requests?limit=#{clamped}")
    end

    def request(method, path, body = nil)
      uri = URI.parse("#{@base_url}/#{path.sub(%r{^/}, '')}")
      http = Net::HTTP.new(uri.host, uri.port)
      http.use_ssl = uri.scheme == 'https'
      http.open_timeout = @timeout_seconds
      http.read_timeout = @timeout_seconds

      req_class = case method.to_s.upcase
                  when 'GET' then Net::HTTP::Get
                  when 'POST' then Net::HTTP::Post
                  when 'PUT' then Net::HTTP::Put
                  when 'PATCH' then Net::HTTP::Patch
                  when 'DELETE' then Net::HTTP::Delete
                  else raise ArgumentError, "Unsupported HTTP method: #{method}"
                  end

      req = req_class.new(uri.request_uri)
      req['Authorization'] = "Bearer #{@api_key}"
      req['Accept'] = 'application/json'
      req['User-Agent'] = 'varkyro-ruby/1.0.0'

      unless body.nil?
        req['Content-Type'] = 'application/json'
        req.body = JSON.generate(body)
      end

      res = http.request(req)
      parsed = begin
        JSON.parse(res.body.to_s)
      rescue JSON::ParserError
        { 'raw' => res.body.to_s }
      end

      code = res.code.to_i
      if code < 200 || code >= 300
        message = parsed.is_a?(Hash) && parsed['error'] ? parsed['error'] : "HTTP #{code}"
        raise Error.new("Varkyro API error (#{code}): #{message}", status_code: code)
      end

      parsed
    end
  end
end
