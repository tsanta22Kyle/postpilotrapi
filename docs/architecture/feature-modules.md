# Feature module structure

NestJS code is organized by capability, with one folder per module directly under `src/`.
The root `AppModule` composes feature and infrastructure modules; it does not own feature
controllers or services.

```text
src/
  app.module.ts
  core/
    core.module.ts
  prisma/
    contract.prisma            # Prisma 8 data contract
    db.ts                      # Prisma runtime client
  brands/
    brands.module.ts
    brands.controller.ts
    brands.service.ts
    brands.repository.ts       # only when persistence queries need a dedicated class
    dto/
      create-brand.dto.ts
    brands.service.test.ts
migrations/
  app/                         # versioned application migration packages
  snapshots/                   # contract snapshots referenced by migrations
```

Keep each feature's module, HTTP controller, use-case service, DTOs, and focused tests
together. Add a repository only when separating persistence queries is useful. Avoid
layer-first folders shared by unrelated features. There is no `entities/` directory:
Prisma owns persistence models in `src/prisma/contract.prisma`, while versioned migration
packages live under `migrations/app` with their contract snapshots under
`migrations/snapshots`. Map Prisma records to API response types instead of exposing
persistence records directly.

Prisma 8 generates migrations from the emitted contract with `prisma contract emit` and
`prisma migration plan`, then applies them with `prisma db migrate`. The retired Prisma 7
`migrate` commands and `migrations/prisma` layout do not apply.

`src/core/` is reserved for application-wide foundation wiring. Business capabilities
such as brands, campaigns, and publications each get their own top-level feature folder.
