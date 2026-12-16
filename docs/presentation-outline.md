# Presentation and Demonstration (10 marks)

## Suggested 7–10 minute presentation
1. Introduce the real-world problem: paper-based VSLA records can be lost and are hard to audit.
2. Explain the solution and intended users.
3. Show the ERD and explain primary/foreign keys.
4. Explain the REST API, JSON, HTTP methods and status codes.
5. Demonstrate in Postman:
   - Register a member (pending approval)
   - Log in and copy JWT
   - Create a group as admin
   - Record savings as treasurer
   - Apply for a loan as member
   - Approve loan as chairperson
   - Record repayment as treasurer
   - View group summary
6. Explain security: password hashing, JWT, role checks, PDO prepared statements, environment variables.
7. Show OpenAPI documentation and test results.
8. Explain deployment and provide the actual working URL.

## Sample technical questions and answers

**What is an API?** An API allows two software systems to communicate using agreed rules.

**What is REST?** REST is an architectural style for building web services around resources and HTTP methods.

**What is the difference between GET and POST?** GET retrieves data; POST creates a new resource.

**Why use MySQL?** It stores related structured records and supports foreign keys and transactions.

**What is a primary key?** A field that uniquely identifies each row in a table.

**What is a foreign key?** A field that links a row to a record in another table.

**What is JWT?** A signed token used to identify an authenticated user on API requests.

**What is authorization?** Checking what an authenticated user is allowed to do.

**How is SQL injection prevented?** Use parameterized prepared statements instead of joining untrusted input into SQL.

**Why hash passwords?** So the original passwords are not stored in the database.

**Why return 401 and 403?** 401 means authentication is missing or invalid; 403 means the user is authenticated but lacks permission.

**How do you know the API works?** By testing successful requests, invalid input, unauthorized access, and expected status codes in Postman.
