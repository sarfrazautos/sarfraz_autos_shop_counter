# Multi-Branch Setup Guide (Simple Overview)

This file explains how our 3 branches run on the **same code** while keeping every branch's **data, stock, customers, and hosting separate**.

---

## 1. Final Setup Summary

| Service | How Many Accounts | What Each Branch Gets |
| :--- | :--- | :--- |
| **GitHub** | **1 account / 1 repo** | All 3 branches use the **exact same code**. |
| **Vercel (Hosting)** | **3 separate accounts** (1 Gmail per branch) | Each branch gets its own link and its own full free limit (100 GB bandwidth + 1M requests/month). |
| **Neon (Database)** | **3 separate accounts** (1 Gmail per branch) | Each branch gets its own separate database, 1 GB storage, 100 CU-hours, and 5 GB transfer/month. |
| **Cloudflare R2 (Images)** | **1 account** (1 card) | **3 separate buckets** — one for each branch (10 GB total free + zero bandwidth charges). |

---

## 2. How Deployment Works (Code Updates)

1. You work inside **this one project** only.
2. Push your code once to the **1 GitHub repo**.
3. All **3 Vercel accounts** are connected to that same GitHub repo.
4. So **1 push automatically updates all 3 websites** at the same time.

> **Important:** Because the GitHub repo is public, **never** commit `.env`, passwords, database URLs, or R2 keys to GitHub. Put all secrets only inside each Vercel project's **Environment Variables**.

---

## 3. How Database Works (Neon)

- Branch 1, Branch 2, and Branch 3 each have a **completely separate Neon database**.
- If someone deletes or edits data in Branch 2, **Branch 1 and Branch 3 are 100% safe**.
- Each branch has its own customers, vendors, stock, sales, purchases, schemes, and cash register.

> **Important reminder:** `git push` updates **website code (Vercel)**, **NOT database tables (Neon)**.
> Whenever you add a new table or column in the future, run the migration command on **all 3 Neon databases** (DB 1, DB 2, DB 3).

---

## 4. How Images Work (Cloudflare R2)

- Only **1 Cloudflare account** and **1 card** are needed.
- Create **3 separate R2 buckets** inside that account:
  - Branch 1: `sarfrazautos-shop-counter-images` *(already created and active)*
  - Branch 2: `sarfrazautos-branch2-images`
  - Branch 3: `sarfrazautos-branch3-images`
- Give each branch its own R2 keys and Public URL in its Vercel `.env`.
- Right now all 600+ product images take only **~81 MB**, so 10 GB free is way more than enough for all 3 branches.

---

## 5. Branch Environment Variables (`.env` on Vercel)

Each Vercel project uses the **same code**, just with **different values** in its Environment Variables:

- **Database:** `DATABASE_URL`, `DATABASE_URL_UNPOOLED` *(that branch's own Neon DB)*
- **Auth:** `BETTER_AUTH_URL` *(that branch's own Vercel link)*, `BETTER_AUTH_SECRET` *(unique random secret)*
- **Admin:** `ADMIN_EMAIL`, `ADMIN_PASSWORD` *(that branch's login)*
- **Cloudflare R2:** `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_S3_ENDPOINT`, `R2_PUBLIC_URL`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` *(that branch's own bucket)*

---

## 6. How Branch-to-Branch Stock Transfer Works

Because databases are separate, automatic live stock transfer between branches is **not** used. Instead:

1. Sending branch records the outgoing stock and downloads a **PDF / Excel file**.
2. Sends that file on **WhatsApp** to the receiving branch.
3. Receiving branch adds/imports that stock into their own system.