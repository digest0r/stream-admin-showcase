variable "account_id" {
  type = string
}

variable "zone_id" {
  type        = string
  description = "Zone ID of the domain."
}

variable "allowed_emails" {
  type        = list(string)
  description = "Who may pass Cloudflare Access. The app's own accounts and roles apply after that."
}

variable "allowed_idps" {
  type        = list(string)
  description = "ID of the one Access login method; with auto-redirect on, Cloudflare accepts only one."
}

variable "tunnel_name" {
  type    = string
  default = "stream-admin"
}

variable "access_application_name" {
  type    = string
  default = "stream-admin"
}

variable "access_policy_name" {
  type    = string
  default = "stream-admin users"
}

variable "admin_hostname" {
  type    = string
  default = "admin.example.com"
}

variable "node_hostname" {
  type    = string
  default = "media.example.com"
}

variable "intake_hostname" {
  type    = string
  default = "intake.example.com"
}

variable "intake_requests_per_10s" {
  type    = number
  default = 10
}
