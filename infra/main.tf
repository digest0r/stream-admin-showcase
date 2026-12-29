# Cloudflare resources around the Worker. The Worker itself, its custom domains, D1 binding and cron are in
# worker/wrangler.toml. See infra/README.md.

terraform {
  required_version = ">= 1.7"
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.30"
    }
  }
}

# Reads the CLOUDFLARE_API_TOKEN environment variable.
provider "cloudflare" {}

# --- Tunnel to the rented media server (docs/adr/0003) ---

resource "cloudflare_zero_trust_tunnel_cloudflared" "restream" {
  account_id = var.account_id
  name       = var.tunnel_name
  config_src = "cloudflare"

  # A new tunnel has a new token, which would have to be entered in the app's Setup screen again.
  lifecycle {
    prevent_destroy = true
  }
}

resource "cloudflare_zero_trust_tunnel_cloudflared_config" "restream" {
  account_id = var.account_id
  tunnel_id  = cloudflare_zero_trust_tunnel_cloudflared.restream.id

  config = {
    ingress = [
      {
        hostname = var.node_hostname
        service  = "http://127.0.0.1:80"
      },
      { service = "http_status:404" },
    ]
  }

  # Destroying this resource wipes the live tunnel's routes.
  lifecycle {
    prevent_destroy = true
  }
}

resource "cloudflare_dns_record" "node" {
  zone_id = var.zone_id
  name    = var.node_hostname
  type    = "CNAME"
  content = "${cloudflare_zero_trust_tunnel_cloudflared.restream.id}.cfargotunnel.com"
  proxied = true
  ttl     = 1
}

# --- Login in front of the dashboard (docs/adr/0006) ---

resource "cloudflare_zero_trust_access_policy" "admins" {
  account_id       = var.account_id
  name             = var.access_policy_name
  decision         = "allow"
  session_duration = "168h"
  include          = [for address in var.allowed_emails : { email = { email = address } }]
}

resource "cloudflare_zero_trust_access_application" "dashboard" {
  account_id       = var.account_id
  name             = var.access_application_name
  type             = "self_hosted"
  domain           = var.admin_hostname
  session_duration = "168h"
  # The one login method offered; visitors are sent straight to it.
  allowed_idps              = var.allowed_idps
  auto_redirect_to_identity = true
  # The dashboard never reads the Access cookie from JavaScript.
  http_only_cookie_attribute = true
  policies = [
    {
      id         = cloudflare_zero_trust_access_policy.admins.id
      precedence = 1
    },
  ]

  # A new application has a new audience, which locks everyone out until ACCESS_AUDIENCE is updated.
  lifecycle {
    prevent_destroy = true
  }
}

# --- Rate limit for the public intake endpoint ---

# This is the whole rate limiting ruleset of the zone: a rule added to it anywhere else is removed on the
# next apply. The Free plan allows one rule, with 10 s windows.
resource "cloudflare_ruleset" "rate_limit" {
  zone_id = var.zone_id
  name    = "default"
  kind    = "zone"
  phase   = "http_ratelimit"

  rules = [
    {
      description = "intake limits"
      expression  = "(http.host eq \"${var.intake_hostname}\" and http.request.uri.path eq \"/v1/stream-keys\")"
      action      = "block"
      ratelimit = {
        characteristics     = ["ip.src", "cf.colo.id"]
        period              = 10
        requests_per_period = var.intake_requests_per_10s
        mitigation_timeout  = 10
      }
    },
  ]
}

output "access_audience" {
  description = "Value of the Worker's ACCESS_AUDIENCE."
  value       = cloudflare_zero_trust_access_application.dashboard.aud
}
