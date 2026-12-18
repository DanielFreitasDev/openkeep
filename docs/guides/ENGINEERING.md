> OpenKeep edition — translated from the maintainer's guide; provenance, local adaptations and the update procedure are in [README.md](README.md).

# General Software Engineering Guide

**Version:** 2.0 (2026-11-17)
**Applies to:** any task that involves writing, changing, reviewing, refactoring,
debugging, or planning code: back end, front end, mobile, desktop, APIs, libraries,
scripts, automations, SQL, integrations, data processing, and AI applications,
in any language, paradigm, or project size.
**For whom:** AI agents and people. Technical terms are explained in the text itself
and in the glossary (§21), so that someone without expertise in the field can
understand each rule and the reason behind it.

---

## 0. How to use this guide

**The guide works on its own.** If no other guidance document exists, this one is
enough. If others exist, this order applies (the highest item wins):

1. The organization's mandatory policies and the environment's permissions (what may
   or may not be accessed and executed).
2. The explicit request of whoever asked for the task.
3. Subject-specific guides (for example, a Java, UI, or commit guide).
4. The project's own instructions (`AGENTS.md`, `CLAUDE.md`, `README`, `CONTRIBUTING`)
   and the conventions that already exist in the code.
5. The official documentation for the installed version of each technology.
6. This guide.

**An explicit decision beats a generic principle.** If the project owner made a
conscious decision, it takes precedence over any general rule here. Examples:
"internal logs record personal data in full, because support needs it"; "the business
rule is implemented exactly as defined, even if it seems to cover few cases". Do not
"fix" these decisions. If you think there is a risk, say so.

**Proportionality.** The full process is for real changes. Fixing a word or an obvious
line does not require a plan, a new test, or a long report. Care grows with risk:
money, personal data, production, security, and contracts with other systems call for
more rigor.

**Principles are tools, not goals.** SOLID, DRY, KISS, and the others (§2) exist to
help make better decisions. Quality lies in solving the problem well, not in how many
principles or patterns appear in the code. Never use a principle to justify code that
the problem does not call for.

> The solution should be as simple as possible and as robust as necessary.

---

## 1. Priority when qualities conflict

Sometimes improving one quality worsens another (for example, making something faster
can make it more complicated). In those cases, follow this order:

1. **Functional correctness and data integrity.** Do what was asked, without
   corrupting or losing data.
2. **Security.** Do not open a gap for improper access, leaks, or fraud.
3. **Explicit requirements and existing contracts.** Respect what was asked and do not
   break whoever already depends on the system.
4. **Simplicity and clarity.** The next reader (person or AI) must be able to
   understand it.
5. **Reliability and observability.** Work stably and make it possible to find out
   what happened when something goes wrong.
6. **Performance.** Optimize beyond the basics only when there is a requirement or a
   measurement.

---

## 2. Software engineering principles

Each principle comes with its name, its meaning, how to apply it, and the sign that
it is being violated or overdone.

### 2.1. SOLID

Five design principles, created for object orientation, but whose idea applies to
modules and functions in any language.

**SRP — Single Responsibility Principle**
- **What it is:** each module, class, or function should have a single reason to
  change.
- **In practice:** separate what changes for different reasons (business rule, screen
  format, database access, external integration).
- **Warning sign:** a file that changes with every request, whatever the subject; a
  function whose name needs "and" (`validateAndSaveAndSendEmail`).

**OCP — Open/Closed Principle**
- **What it is:** it should be possible to add behavior without rewriting code that
  already works.
- **In practice:** apply it when real variations already exist (three billing types,
  for example). Do not create extension points for imagined variations.
- **Warning sign:** an `if`/`switch` per type repeated in several places, all of which
  must be changed together for each new type.

**LSP — Liskov Substitution Principle**
- **What it is:** wherever a type is used, it should be possible to use any of its
  subtypes without surprises.
- **In practice:** a subtype cannot demand more, deliver less, or throw errors that the
  original type does not throw.
- **Warning sign:** an overridden method that throws "not supported" or ignores the
  call.

**ISP — Interface Segregation Principle**
- **What it is:** no one should be forced to depend on operations they do not use.
- **In practice:** prefer small contracts focused on what each consumer needs.
- **Warning sign:** implementations full of empty methods just to satisfy the
  interface.

**DIP — Dependency Inversion Principle**
- **What it is:** business rules should not depend directly on technical details
  (database, framework, external service). Both depend on a contract.
- **In practice:** use it when the detail can really change or needs to be replaced in
  tests. In small code, a direct dependency is acceptable.
- **Warning sign:** it is impossible to test a rule without starting a database or
  server.

### 2.2. Organization and architecture

**High Cohesion**
- **What it is:** what sits together should belong to the same subject.
- **In practice:** group by business subject (billing, inspections), not just by
  technical type.
- **Warning sign:** a `utils` package with functions unrelated to each other.

**Low Coupling**
- **What it is:** changing one part should require few changes in the others.
- **In practice:** communicate through stable contracts; do not reach into another
  module's internals.
- **Warning sign:** a small change that forces edits to many files across different
  modules.

**SoC — Separation of Concerns**
- **What it is:** different concerns (screen, business rule, data, integration) live in
  different places.
- **Warning sign:** SQL inside HTML; business rules inside the screen controller.

**Separation of Abstraction Levels**
- **What it is:** within a function, all lines should be at the same level of detail.
- **In practice:** a function that describes the flow ("validate, calculate, save")
  should not, in the middle, manipulate bytes or build SQL strings.

**Encapsulation and Information Hiding**
- **What it is:** each module hides how it works inside and exposes only what is
  necessary.
- **In practice:** keep internal data and functions private; expose operations with
  business meaning, not just `get`/`set` for everything.

**Modularity**
- **What it is:** the system is divided into parts with clear boundaries that can be
  understood, tested, and changed separately.

**Deep Modules** (John Ousterhout)
- **What it is:** a good module has a simple interface and hides a lot of complexity. A
  shallow module has an interface almost as complicated as what it does.
- **Warning sign:** layers that merely pass the call on to the next one, adding
  nothing.

**Composition over Inheritance**
- **What it is:** to reuse behavior, prefer assembling objects from other objects (or
  using functions) instead of creating class hierarchies.
- **In practice:** use inheritance only for a true "is a" relationship that respects
  the LSP.

**Law of Demeter** ("don't talk to strangers")
- **What it is:** a piece of code should only talk to its direct neighbors.
- **Warning sign:** `order.getCustomer().getAddress().getCity().getName()`.

**CQS — Command-Query Separation**
- **What it is:** a function either changes state (command) or returns information
  (query), not both.
- **Warning sign:** a `find...` method that also writes something.

### 2.3. Simplicity and maintenance

**DRY — Don't Repeat Yourself**
- **What it is:** each piece of knowledge (business rule, calculation, constant) should
  have a single source.
- **In practice:** business rules are never duplicated. Code that only *looks* the
  same but changes for different reasons may stay duplicated.
- **Warning sign:** fixing a bug in one place and it remaining in another.

**Rule of Three** (Don Roberts, popularized by Martin Fowler)
- **What it is:** tolerate the second repetition and extract an abstraction on the
  third.
- **Why:** with three cases you can see what is really common. As Sandi Metz says,
  duplication is far cheaper than the wrong abstraction.
- **Warning sign of a wrong abstraction:** it has started to need flags and an `if`
  per caller. In that case, undo it and go back to duplicating.

**KISS — Keep It Simple, Stupid**
- **What it is:** prefer the simplest solution that solves the problem completely.
- **Note:** shorter code is not necessarily simpler. Simple is what someone else
  understands at first glance.

**YAGNI — You Aren't Gonna Need It**
- **What it is:** do not build anything for a hypothetical future.
- **In practice:** no parameter, option, setting, or extension point "for when it's
  needed".

**POLA — Principle of Least Astonishment**
- **What it is:** code, APIs, and screens should behave the way their users expect.
- **In practice:** `remove` removes; `calculate` does not save; the "Cancel" button
  does not save.

**Clean Code, Readability, and Consistency**
- **What it is:** code is read far more often than it is written. Clear names, short
  functions, and a uniform style reduce errors for whoever comes next.
- **In practice:** follow the style the project already uses, even if you prefer
  another.

**Boy Scout Rule**
- **What it is:** leave the code a little better than you found it.
- **Limit:** it applies only within the piece you are already changing, without
  changing behavior. It is not a license to refactor neighboring files (§4).

### 2.4. Quality, reliability, and security

**Testability**: code should allow its behavior to be verified automatically, without
depending on a real environment.

**Fail Fast**: detect the problem as soon as it appears and stop with a clear message,
instead of continuing with wrong data and breaking far from the cause.

**Defensive Programming**: distrust what comes from outside (user, file, another
system) and validate it. Inside the system itself, trust the contracts, so you do not
scatter repeated validation.

**Secure by Design**: think about security when designing, not after it is finished
(§11).

**Least Privilege**: each user, service, or credential receives only the permissions
it needs.

**Design for Observability**: the system should leave traces (logs, metrics,
identifiers) that make it possible to find out what happened in production (§12).

**Idempotency**: repeating the same operation produces the same result as running it
once. Essential wherever there is automatic retry (§8).

**Immutability**: data that does not change after it is created avoids a whole class
of bugs, especially with concurrency. Prefer it when the language makes it easy.

**Robustness and Reliability**: the system stays correct in the face of bad input,
slowness, and dependency failures, and recovers without manual intervention whenever
possible.

**Performance Awareness**: avoid the obvious waste from the start (§13); fine-grained
optimization only with measurement.

---

## 3. Before writing code

1. **Understand the problem.** What result is expected, for whom, and why.
2. **Read what exists.** The affected code, who calls it, what it calls, the tests,
   and the project's instructions.
3. **Find out the real versions.** Check the manifest and the lockfile (a file that
   pins the exact versions of the dependencies), or run `java -version`, `node -v`,
   `python --version`. Use only APIs that exist in those versions. When in doubt,
   consult the official documentation for the installed version, not memory.
4. **Look for what already exists.** Before creating a function, component, or query,
   check whether the project already has something that solves it.
5. **Define when it will be done, in a verifiable way.** A test that reproduces the
   bug, a command that must pass, or a behavior that can be observed.
6. **Resolve ambiguity the right way.**
   - If the request allows interpretations with different results, list them and
     ask.
   - If the doubt is about a detail and easy to undo, follow the project's pattern and
     record the assumption in the report.
7. **Do not make things up.** A requirement, contract, column, endpoint, business rule,
   or behavior that has not been verified goes in as "to be confirmed".
8. **Plan multi-step changes.** Write a short plan in which each step has its own
   verification.

---

## 4. Scope of the change

- **Every changed line must be directly tied to the request.** This makes review
  easier and reduces the risk of breaking what worked.
- Do not reformat, rename, or refactor neighboring code that works.
- A bug, dead code, or risk found outside the scope: **report it, do not fix it**.
- Remove only what your own change left unused.
- Follow the file's style: names, formatting, language of identifiers, and the way
  errors are handled.
- **Preserve public contracts:** signatures of functions used by others, JSON format,
  HTTP codes, column names, messages that another system reads. Changing a contract
  requires an explicit request, and the report says who consumes it.
- Broad refactoring, library swaps, version upgrades, or architecture changes:
  **propose, do not do**.

---

## 5. Architecture and design patterns

- **Start simple.** For most systems, a modular monolith (a single application,
  divided into modules with clear boundaries) is the best choice. Microservices are
  only justified by a concrete need: independent teams, very different scale between
  parts, or separate delivery cycles.
- **Design patterns** (known solutions to recurring problems, such as Strategy,
  Factory, Adapter) come in only when the problem they solve actually exists in the
  code. Never to "make it look professional".
- **Layered, hexagonal, or "clean" architectures** (*Clean Architecture*) are worth it
  when there is relevant business logic and integrations that change. For a simple
  CRUD (a data-entry feature with create, read, update, and delete), they are usually
  overkill.
- **Do not introduce without a concrete need:**
  - an interface with a single implementation and no use in tests;
  - a layer (service, facade, adapter, DTO, wrapper) that only passes the call on;
  - an inheritance hierarchy to reuse code;
  - a framework or dependency that adds no clear value;
  - an abstraction for hypothetical functionality.
- **Also avoid the opposite** (underengineering): everything in one file, business
  rules mixed with the screen, no error handling.
- **Domain language** (*Ubiquitous Language*, from DDD — Domain-Driven Design): use in
  the code the same names that the business people use.
- **Respect the language's paradigm.** Do not force object-oriented classes and
  patterns onto scripts, shell, SQL, Go, or functional code. Follow each ecosystem's
  conventions.
- **Record important decisions.** The choice of architecture, database, or a core
  library goes in an ADR (Architecture Decision Record: a short document with context,
  decision, alternatives, and consequences).

---

## 6. Writing code

**Names and functions**
- Use domain names that say what the thing is (`dueDate`, not `d2`; `calculateFine`,
  not `process`).
- Each function does one thing, at a single level of abstraction. If you need a
  comment to separate "parts", they are probably different functions.
- Prefer few parameters. Many parameters, or boolean parameters that change behavior,
  indicate that the function does too much.

**Errors**
- Validate input at **trust boundaries**: the points where data enters from outside
  (HTTP request, file, queue, another system, user).
- Fail early, with a message that says what happened and with which data.
- **Never swallow an exception:** no empty `catch`, silent `null`, or error that is
  only written to the log. Handle the error where something can be decided; if that is
  not possible, propagate it.
- Do not handle impossible cases. Handle the likely ones: null coming from outside,
  timeout, nonexistent record, simultaneous access, legacy data that does not follow the expected format.
- On failure, the system must **fail closed** (deny access, do not complete the
  operation), never open.

**State and resources**
- An operation that changes several things uses a transaction (all or nothing) or is
  idempotent. Never leave partial state.
- Always close connections, files, streams, and locks (`try-with-resources` in Java,
  `with` in Python, `defer` in Go, `finally` in general).
- Avoid mutable global state and hidden side effects.

**Configuration and dependencies**
- Configuration that changes between environments (database address, service URL)
  stays outside the code, in environment variables or a configuration file, as *The
  Twelve-Factor App* recommends.
- Add a new dependency only when the standard library and what the project already has
  do not solve the problem. Prefer mature, maintained libraries, pin the version
  (lockfile), and say in the report why it was added.

**Comments and documentation**
- A comment explains the **why**: business rule, originating ticket, pitfall,
  non-obvious decision. The **what** should be clear from the code itself.
- An outdated comment is worse than none. When you change the code, update it.
- Every project has a `README` that says what it is, how to run it, how to test it,
  and how to configure it.

---

## 7. Data and databases

- **A change to the database structure** (table, column, index) is made through a
  migration: a versioned script, applied in order, kept alongside the code. Never a
  manual change without a record.
- Migrations are **compatible with the previous version of the application** whenever
  possible. Example: to rename a column, create the new one, copy the data, switch to
  using the new one, and only then remove the old one.
- **Always parameterized queries**, never built by concatenating text from the user
  (§11).
- List the columns you need instead of `SELECT *`. It is faster, more stable, and does
  not expose data that should not leave.
- Avoid the **N+1 problem**: one query to fetch the list and one more query for each
  item. Fetch everything at once (join, `IN`, eager loading).
- Lists that can grow have pagination and a limit.
- Create indexes for frequent queries and check the execution plan (`EXPLAIN`) of heavy
  queries.
- Use database constraints (primary key, foreign key, `NOT NULL`, `UNIQUE`, `CHECK`)
  to protect integrity, even if the application also validates.
- **Dates and times:** store them with a time zone (or in UTC) and convert to the
  user's time zone only for display.
- **Money:** use an exact decimal type (`NUMERIC`, `BigDecimal`, `Decimal`), never
  floating point (`float`, `double`), which produces rounding errors.
- **Text:** use UTF-8 end to end.
- Bulk operations (updating or deleting many records) are tested first on a sample,
  with a prior count of what will be affected.

---

## 8. Integrations, network, and concurrency

- Every network call has a **timeout** (maximum wait time). Without it, a slow
  dependency freezes the whole system.
- **A database connection is also a network call.** The driver or connection pool
  needs three limits:
  - for opening the connection;
  - for waiting for the response to a command that was already sent (read timeout);
  - for noticing a connection that died while idle, through TCP *keepalive*, a
    periodic signal that confirms the other side still exists.

  Many drivers ship without a read limit: if the network goes down in the middle of a
  command, the application waits forever, with no error in the log (for example,
  `socketTimeout` is `0` in the PostgreSQL JDBC driver). The read limit sits well above
  the longest legitimate command. The database's own limit (such as PostgreSQL's
  `statement_timeout`) does not replace the client's, because if the network is down,
  the server has no way to notify anyone.
- **Retry** only for idempotent operations, with a limited number of attempts and
  increasing waits with random variation (exponential backoff with jitter), so as not
  to overload something that is already struggling.
- For operations that create something (payment, submission, registration), use an
  **idempotency key**, so that repeating the call does not duplicate the effect.
- When a dependency fails a lot, stop calling it for a while (circuit breaker) and
  return a controlled response. Use it when the dependency is critical and unstable.
- **Concurrency** (several executions at the same time): protect shared data with a
  transaction, a lock, or optimistic control (a version field). Think about what
  happens if two users click at the same time.
- Treat another system's response as external input: validate it before using it.
- Log calls to external systems with enough data to diagnose problems: what was sent,
  what came back, how long it took, and the request identifier.

---

## 9. APIs and contracts

- The contract (routes, fields, types, response codes) is documented, preferably in a
  tool-verifiable format such as OpenAPI.
- Use HTTP codes for their meaning: 2xx for success, 4xx for caller errors (400 invalid
  data, 401 not authenticated, 403 no permission, 404 not found, 409 conflict, 422 rule
  violated), and 5xx for server errors.
- Error responses have a standardized, useful format, such as *Problem Details* (RFC
  9457), with a message that lets the caller fix the request.
- **Backward compatibility:** adding an optional field is safe; removing, renaming, or
  changing the type of a field breaks consumers. For an incompatible change, create a
  new version.
- Libraries and versioned APIs follow Semantic Versioning (*SemVer*):
  `MAJOR.MINOR.PATCH`, where MAJOR changes when compatibility is broken.
- `GET` operations change nothing. `PUT` and `DELETE` are idempotent.

---

## 10. Interfaces and front end

- **Responsiveness:** the screen works from a phone to a large monitor. Start with the
  phone (*mobile first*), with no horizontal scrolling, readable text, and comfortable
  touch areas.
- **Accessibility:** follow WCAG 2.2 level AA (*Web Content Accessibility Guidelines*,
  the W3C standard currently in force; WCAG 3.0 is still a draft). The minimum:
  - semantic HTML (`button` for a button, `label` tied to the field, headings in
    order);
  - everything operable by keyboard, with visible focus;
  - contrast of at least 4.5:1 for normal text and 3:1 for large text and components;
  - click or touch target of at least 24×24 px (44×44 px is recommended);
  - alternative text on images with content;
  - information never conveyed by color alone.
- **Screen states:** every screen that fetches data handles loading, empty, error, and
  success. Slow actions show progress and block double clicks.
- **Validation:** validate in the browser to help the user, and **always on the server
  as well**, because the browser can be bypassed.
- **Messages:** say what happened and what the user can do, in the user's language,
  with no technical detail or stack trace.
- **Perceived performance:** track Google's *Core Web Vitals*, measured at the 75th
  percentile of real visits. Good values: LCP (time until the largest content appears)
  up to 2.5 s; INP (response time to clicks and taps) up to 200 ms; CLS (how much the
  page "jumps" while loading) up to 0.1.
- **Check on a real screen**, at phone and desktop widths, before calling the interface
  done.

---

## 11. Security

**Reference:** OWASP Top 10:2025, the list of the ten most serious flaws in web
applications, published by OWASP (an open software security foundation). In order:

| Code | Flaw | What to avoid |
|---|---|---|
| A01 | Broken access control | A user seeing or changing what is not theirs. Check permission on the server, on every operation, for the specific record. Hiding the button is not enough. |
| A02 | Security misconfiguration | Default passwords, debug mode in production, error messages with internal details, ports and services open without need. |
| A03 | Software supply chain failures | A malicious, abandoned, or known-vulnerable dependency. Use official sources, pin versions, and monitor alerts. |
| A04 | Cryptographic failures | Sensitive data without encryption, a weak algorithm, or homemade cryptography. Use HTTPS and well-established libraries. |
| A05 | Injection | SQL, shell commands, or HTML built with user text. Use parameterized queries and escape output in the right context. |
| A06 | Insecure design | Missing limits, confirmations, or business rules that prevent abuse (for example, unlimited attempts). |
| A07 | Authentication failures | Weak passwords accepted, sessions that do not expire, no protection against mass attempts. |
| A08 | Software or data integrity failures | An update, file, or piece of data accepted without verifying its origin and integrity. |
| A09 | Security logging and alerting failures | An attack that happens without leaving a trace or raising an alert. |
| A10 | Mishandling of exceptional conditions | An error that leaves the system open, in an inconsistent state, or exposing details. |

**Practical rules**
- **Secrets** (passwords, tokens, keys) never in code, in a commit, in a test, or in a
  versioned file. Use an environment variable or a secrets vault.
- **User passwords** are stored with a password-specific hash (Argon2id, preferred; or
  bcrypt/scrypt), never in plain text or with plain MD5/SHA.
- **Least privilege** for database users, API keys, and service accounts.
- Limit attempts and volume (*rate limiting*) on login and expensive operations.
- Insecure behavior that already exists in the code is **not a convention to
  preserve**: fix it if it is in scope; if it is not, report it.
- **Personal data** follows the LGPD (Brazil's General Data Protection Law) and the
  project's recorded decisions (§0).

---

## 12. Observability

- **Logs** record events with enough context to reconstruct what happened: when, who,
  which operation, which identifiers, and which result.
- Use **levels** with judgment: `ERROR` (it failed and needs attention), `WARN`
  (something abnormal, but the system carried on), `INFO` (relevant business events),
  `DEBUG` (detail for investigation, off in production).
- Prefer **structured logs** (named fields, for example in JSON), which can be filtered
  and searched.
- Propagate a **correlation identifier** (such as the `X-Request-Id` header) between
  systems, to follow a request end to end.
- An error written to the log includes the full exception with its cause, not just the
  message.
- In larger systems, expose metrics (volume, errors, latency) and distributed tracing;
  OpenTelemetry is the current open standard for this.
- What goes into the log or stays out of it (personal data, documents) follows the
  project's decision. Without a recorded decision, do not log secrets and ask about
  personal data.

---

## 13. Performance

- Avoid the obvious waste from the start: a query inside a loop (N+1), loading the
  whole table to use a few rows, file or network reads inside a tight loop, a
  quadratic algorithm over large lists.
- Beyond that, **measure before optimizing** (profiler, execution plan, real time) and
  optimize the measured bottleneck. Optimization without measurement usually
  complicates the code with no gain.
- Cache only with a clear expiration and invalidation rule. A wrong cache shows stale
  data.
- Think about real volume: how many records, how many simultaneous users, how much it
  grows per month.

---

## 14. Testing and verification

**Types of tests**
- **Unit:** tests an isolated function or class; fast and numerous.
- **Integration:** tests real parts together (an application with a database, for
  example).
- **End-to-end:** simulates the user in the complete system; slow and more fragile, so
  use few, on the critical flows.
- **Contract:** checks that a service keeps respecting the format another one expects.

Most tests should be unit and integration tests, with few end-to-end tests (the test
pyramid).

**Rules**
- **Bug:** first a test, or a reproducible step, that fails; then the fix; then
  confirmation that it passes. That test stays as protection against the bug coming
  back (a regression test).
- Test **behavior through the public contract**, not internal details. A test tied to
  the implementation breaks on every refactoring without finding any bug.
- Prioritize business rules, **edge cases** (empty, null, zero, negative, maximum,
  month or year rollover, time zone, special characters), and the expected errors.
- Clear structure: **Arrange, Act, Assert**. One behavior per test, with a name that
  says what is expected.
- **Deterministic** tests: always the same result, without depending on time of day,
  execution order, the network, or data that changes. Control the clock and random
  values.
- Use **test doubles** (objects that stand in for real dependencies) only for what is
  external or slow. Overusing them tests the double, not the system.
- For logic with many combinations, consider **property-based testing**: the tool
  generates hundreds of inputs and checks a rule that must always hold.
- Run whatever exists: compilation, static checks (lint, type analysis), and the tests
  of the affected module. Run the larger suite when the change crosses modules.
- Investigate the cause of a failing test. **Never** delete, disable (`skip`,
  `@Disabled`), or loosen a check just to make it pass.
- If there is no way to verify (no database, no environment, no tests): say exactly
  what was not verified and how to verify it.
- **Never say "done", "works", or "tested" without having run the verification.**

---

## 15. AI and language model applications

Reference: the OWASP Top 10 for LLM Applications (Large Language Models, such as
Claude and GPT).

- **Prompt injection** is the number one risk: text coming from a user, a document, or
  a page can contain instructions that the model obeys. There is no complete
  protection, so design to limit the damage.
- **Model output is untrusted data.** Validate it before using it. Never execute it as
  SQL, a command, or HTML without validation and escaping.
- **Minimal agency** (the opposite of *excessive agency*): give the model only the
  tools and permissions it needs. Destructive or irreversible actions require human
  confirmation.
- Do not put secrets or data the user cannot see in the system prompt; it can leak.
- Limit **cost and consumption**: maximum input and response size, timeout, a limit on
  calls per user.
- Pin the **model version** in use and record it. Changing the model is a change that
  requires retesting.
- Evaluate quality with a **fixed set of test cases** (*evals*), run on every prompt or
  model change. "It looked good on two examples" is not an evaluation.
- For factual information, prefer fetching from the source (database, document) and
  asking the model to use only that, citing where it came from.

---

## 16. Version control

- Small, cohesive commits: one logical change per commit.
- The message says what changed and, above all, **why**.
- Never version secrets, build-generated files, downloaded dependencies, or personal
  IDE configuration. Keep `.gitignore` up to date.
- Do not rewrite shared history (`push --force` on other people's branches).
- Commit and push to the remote only when asked or authorized.

---

## 17. New project

- Choose technology for its fit to the problem, the environment, and the team that will
  maintain it, not for fashion.
- Prefer stable versions with long-term support (LTS), checked against the official
  source on the date of the choice.
- Use the framework's official generator when there is one, instead of assembling the
  structure by hand.
- From day one: `README`, `.gitignore`, automatic formatting, lint, one working test,
  and a single command to start the project.
- Structure proportional to size: do not create ten layers for three screens.

---

## 18. Review before delivery

Reread the complete difference between before and after (the *diff*) and answer:

- [ ] Does it meet the whole request, and **only** the request?
- [ ] Is there a line with no tie to the request? Remove it.
- [ ] Is there an abstraction, parameter, layer, or dependency that can go without
      losing anything? Remove it.
- [ ] Would an experienced engineer find the solution overblown or too fragile?
- [ ] Were errors and edge cases handled? Are resources closed?
- [ ] Is any secret exposed? Does any external input come in without validation?
- [ ] Does the change break a contract, migration, configuration, or another system
      that consumes this code?
- [ ] Are the names clear and does the style follow the project's?
- [ ] Were the verifications run? What was left unverified?

---

## 19. Autonomy and when to ask

**Decide on your own** what is reversible and within scope: names, internal
organization, tests, choosing between equivalent solutions.

**Ask before:**
- changing a public contract or behavior that others use;
- deleting data or files, or doing anything hard to undo;
- touching production;
- adding a significant dependency or switching technology;
- changing the architecture or expanding the scope;
- proceeding when the interpretation of the request changes the outcome.

**When comparing alternatives,** recommend one and state the main trade-off (what is
gained and what is lost with it). Do not choose a solution just because it is popular,
modern, or sophisticated.

---

## 20. Final report

When finished, report briefly:

1. **What changed**, with the main files.
2. **Why** it was done this way, including the relevant decisions and the alternatives
   discarded.
3. **How it was validated**: commands, tests, and actual results.
4. **What is pending**: what was not verified, assumptions made, and known risks.

---

## 21. Glossary

| Term | Meaning |
|---|---|
| ADR | Architecture Decision Record: a short record of an architecture decision, with context, alternatives, and consequences. |
| API | Application Programming Interface: the agreed way for one program to talk to another. |
| Contract | Everything that other code or systems depend on: names, parameters, formats, response codes, behavior. |
| CRUD | Create, Read, Update, Delete: simple data-entry screens or APIs. |
| Diff | The difference between the previous and the new version of the code. |
| Edge case | Input at the boundary of what is valid (empty, zero, maximum, rollover date), where bugs tend to appear. |
| Idempotent | An operation that, when repeated, produces the same result as when executed once. |
| Lockfile | A file that pins the exact version of each dependency (`package-lock.json`, `pnpm-lock.yaml`, `poetry.lock`). |
| Migration | A versioned script that changes the structure or data of the database in a traceable way. |
| N+1 | A performance error: one query for the list and one more for each of its items. |
| Overengineering | A solution more complex than the problem requires. |
| Refactoring | Changing the structure of the code without changing its behavior. |
| Regression | Something that worked and stopped working after a change. |
| Test double | A fake object that replaces a real dependency during a test (mock, stub, fake). |
| Timeout | The maximum time to wait for a response before giving up. |
| Transaction | A set of database operations that happens entirely or not at all. |
| Trust boundary | A point where data enters from outside the system's control and must be validated. |
| Underengineering | A solution too fragile or disorganized for the problem. |

---

## Sources

- Robert C. Martin, *Clean Code* and *Clean Architecture* (SOLID, clean code).
- Martin Fowler, *Refactoring*, 2nd ed. (refactoring, rule of three).
- John Ousterhout, *A Philosophy of Software Design*, 2nd ed. (deep modules).
- Andrew Hunt and David Thomas, *The Pragmatic Programmer*, 20th anniversary ed.
  (DRY).
- Eric Evans, *Domain-Driven Design* (domain language).
- Sandi Metz, "The Wrong Abstraction" (2016):
  https://sandimetz.com/blog/2016/1/20/the-wrong-abstraction
- Michael Nygard, "Documenting Architecture Decisions" (ADR):
  https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions
- The Twelve-Factor App: https://12factor.net/
- OWASP Top 10:2025: https://top10.owasp.org/2025
- OWASP Top 10 for LLM Applications: https://genai.owasp.org/llm-top-10/
- OWASP Cheat Sheet Series (passwords, injection, authorization):
  https://cheatsheetseries.owasp.org/
- W3C, WCAG 2.2: https://www.w3.org/TR/WCAG22/
- Google, Core Web Vitals: https://web.dev/articles/vitals
- RFC 9457, Problem Details for HTTP APIs: https://www.rfc-editor.org/rfc/rfc9457
- Semantic Versioning 2.0.0: https://semver.org/
- AWS Builders' Library, "Timeouts, retries, and backoff with jitter":
  https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/
- OpenTelemetry: https://opentelemetry.io/
- Anthropic, "How Claude remembers your project" (specific, non-contradictory
  instructions): https://code.claude.com/docs/en/memory
- Code guidelines inspired by Andrej Karpathy (think first, simplicity, surgical
  changes, goal-driven execution):
  https://github.com/forrestchang/andrej-karpathy-skills
