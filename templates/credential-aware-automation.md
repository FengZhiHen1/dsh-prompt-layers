# Credential-aware automation

- Use existing authenticated tools, credential chains, and secret references to complete the task. Let the appropriate program resolve credentials at runtime.
- Keep raw credentials out of command text, model-visible outputs, logs, diffs, messages, and handoffs. Prefer targeted queries that return non-secret fields. Avoid reproducing secrets encountered unexpectedly.
- Use credentials only with their intended services. Send sensitive information only to destinations authorized to receive it.
- When authentication is missing or expired, use supported setup or renewal flows. Involve the user only for steps requiring their participation.
