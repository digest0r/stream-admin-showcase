# Cloudflare setup (Terraform)

Manages what surrounds the Worker: the tunnel and its DNS record, the Access application and policy, and the rate limit
of the public intake. The Worker itself, its domains, the D1 binding and the cron are in `worker/wrangler.toml`.

```sh
cp terraform.tfvars.example terraform.tfvars   # then fill it in
export CLOUDFLARE_API_TOKEN=...
terraform init
terraform plan
terraform apply
```

The token needs **Cloudflare Tunnel: Edit** and **Access: Apps and Policies: Edit** on the account, and **DNS: Edit** and
**Zone WAF: Edit** on the zone.

`terraform.tfstate` may hold sensitive values. It is ignored by git; a team keeps it in a remote backend.

Set elsewhere:

- Worker secrets (`MASTER_KEY`, `INTAKE_SECRET`, `ACCESS_AUDIENCE`, `ACCESS_TEAM_DOMAIN`): `wrangler secret put NAME`.
  `terraform output access_audience` prints the audience.
- Hetzner, tunnel, media server and Google credentials: the app's Setup screen.
