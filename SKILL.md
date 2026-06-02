# Architect Skill

The `architect()` tool is a specialized function for performing high-level code reviews and architectural analysis. It should be used when a comprehensive review of changes is required, focusing on:

1.  **Correctness**: Ensuring the code performs as intended and handles edge cases.
2.  **Maintainability**: Evaluating the clarity, structure, and documentation of the code.
3.  **Performance**: Identifying potential bottlenecks or inefficient patterns.
4.  **Security**: Checking for vulnerabilities and adherence to security best practices.
5.  **Architectural Alignment**: Ensuring changes fit within the overall system design.

## Usage

When the `architect()` tool is called, you should provide:

*   **Rationale**: A brief explanation of why the review is being conducted.
*   **Context**: Relevant background information, including the goals of the changes and any specific areas of concern.
*   **Analysis**: A detailed breakdown of the findings, organized by the criteria mentioned above.
*   **Recommendations**: Actionable suggestions for improvements or fixes.

## Example

```typescript
// Example call to architect()
architect({
  rationale: "Reviewing the new authentication module implementation.",
  context: "This module replaces the old session-based auth with JWT-based auth to support horizontal scaling.",
  analysis: {
    correctness: "The JWT generation and validation logic appear sound. However, the refresh token rotation logic has a race condition.",
    maintainability: "The code is well-structured and follows the established patterns. Some helper functions could use better names.",
    performance: "The use of a centralized Redis store for blacklisting tokens is efficient.",
    security: "Secrets are correctly handled using environment variables. CSRF protection needs to be explicitly enabled for the new endpoints.",
    alignment: "The change is aligned with the goal of moving towards a stateless architecture."
  },
  recommendations: [
    "Fix the race condition in refresh token rotation by using an atomic operation in Redis.",
    "Rename `validateTokenHelper` to `verifyJwtSignature` for clarity.",
    "Enable CSRF protection for all new API routes."
  ]
});
```
