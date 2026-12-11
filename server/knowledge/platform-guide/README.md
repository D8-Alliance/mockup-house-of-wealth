# Platform guides for the AI chat

One file per role: what the role does in Wealth Pooling, where its work is, and the steps for common tasks, in
English and Bahasa Melayu. The chat answers questions about the system ("what can I do as Country Admin?",
"di mana saya semak KYC?") from these guides, not from the AAOIFI standards.

Each file becomes one knowledge-base document (GLOBAL, category PLATFORM_GUIDE) in DRAFT. It reaches the chat only
after a review and an approval by two other people, like every knowledge-base document:

    cd server
    npx tsx scripts/load-platform-guide.ts --by USR-SYS-002

Then, in AI Wealth Engine > Knowledge Base, review and approve each "Platform guide: ..." document.

When a guide changes, edit the file and run the script again: it adds the changed guide as a new DRAFT version.
After the new version is approved, supersede the old one in the Knowledge Base so only the latest is used.

Rules for writing a guide:
- Describe only what the system does today. Check it against DOKUMENTASI_SISTEM.md.
- Start each paragraph with the role name ("Super Admin:", "Pentadbir Super Admin:"): each paragraph may be
  found on its own, without the title.
- Keep the English and Malay sections saying the same thing.
