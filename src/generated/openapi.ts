// OpenAPI 3.1 document derived from spec entities, commands, queries, error_taxonomy, and auth_schemes.
export const openapi = {
  "openapi": "3.1.0",
  "info": {
    "title": "Problem Studio Backend Specification",
    "version": "9.11.0",
    "description": "Six-axis backend spec for the Problem Studio epistemic reasoning service.",
    "x-evolution-policy": {
      "policy": "versioned-hard-cutover",
      "adr": "docs/adr/0006-api-evolution-policy.md",
      "summary": "One API version in production; whole-API semver (this version = package version); breaking changes ride a major, are recorded in CHANGELOG.md, and reject removed shapes with the ER:* problem envelope. Consumers integrate via pinned tagged releases and upgrade deliberately."
    }
  },
  "paths": {
    "/facts": {
      "post": {
        "operationId": "CreateFact",
        "summary": "CreateFact (command, spec extension)",
        "tags": ["commands"],
        "requestBody": { "required": true, "content": { "application/json": { "schema": { "$ref": "#/components/schemas/CreateFactCommand" } } } },
        "responses": {
          "201": { "description": "Created", "content": { "application/json": { "schema": { "$ref": "#/components/schemas/Fact" } } } },
          "401": { "description": "unauthorized", "content": { "application/problem+json": { "schema": { "$ref": "#/components/schemas/ProblemDetails" } } } },
          "403": { "description": "forbidden", "content": { "application/problem+json": { "schema": { "$ref": "#/components/schemas/ProblemDetails" } } } },
          "409": { "description": "idempotency_conflict", "content": { "application/problem+json": { "schema": { "$ref": "#/components/schemas/ProblemDetails" } } } },
          "422": { "description": "validation_failed", "content": { "application/problem+json": { "schema": { "$ref": "#/components/schemas/ProblemDetails" } } } }
        }
      }
    },
    "/facts/{id}": {
      "get": {
        "operationId": "GetFact",
        "summary": "GetFact (query, spec extension)",
        "tags": ["queries"],
          "parameters": [ { "name": "id", "in": "path", "required": true, "schema": { "type": "string" } } ],
        "responses": {
          "200": { "description": "Success", "content": { "application/json": { "schema": { "$ref": "#/components/schemas/Fact" } } } },
          "401": { "description": "unauthorized", "content": { "application/problem+json": { "schema": { "$ref": "#/components/schemas/ProblemDetails" } } } },
          "403": { "description": "forbidden", "content": { "application/problem+json": { "schema": { "$ref": "#/components/schemas/ProblemDetails" } } } },
          "404": { "description": "not_found", "content": { "application/problem+json": { "schema": { "$ref": "#/components/schemas/ProblemDetails" } } } }
        }
      }
    },
    "/problems/{problemId}/facts": {
      "get": {
        "operationId": "ListFactsForProblem",
        "summary": "ListFactsForProblem (query, spec extension)",
        "tags": ["queries"],
          "parameters": [ { "name": "problemId", "in": "path", "required": true, "schema": { "type": "string" } } ],
        "responses": {
          "200": { "description": "Success", "content": { "application/json": { "schema": { "type": "object", "properties": { "items": { "type": "array", "items": { "$ref": "#/components/schemas/Fact" } }, "nextCursor": { "type": ["string", "null"] } }, "required": ["items"] } } } },
          "401": { "description": "unauthorized", "content": { "application/problem+json": { "schema": { "$ref": "#/components/schemas/ProblemDetails" } } } },
          "403": { "description": "forbidden", "content": { "application/problem+json": { "schema": { "$ref": "#/components/schemas/ProblemDetails" } } } }
        }
      }
    },
    "/sources": {
      "post": {
        "operationId": "CreateSource",
        "summary": "CreateSource (command, spec extension)",
        "tags": ["commands"],
        "requestBody": { "required": true, "content": { "application/json": { "schema": { "$ref": "#/components/schemas/CreateSourceCommand" } } } },
        "responses": {
          "201": { "description": "Created", "content": { "application/json": { "schema": { "$ref": "#/components/schemas/Source" } } } },
          "401": { "description": "unauthorized", "content": { "application/problem+json": { "schema": { "$ref": "#/components/schemas/ProblemDetails" } } } },
          "403": { "description": "forbidden", "content": { "application/problem+json": { "schema": { "$ref": "#/components/schemas/ProblemDetails" } } } },
          "409": { "description": "idempotency_conflict", "content": { "application/problem+json": { "schema": { "$ref": "#/components/schemas/ProblemDetails" } } } },
          "422": { "description": "validation_failed", "content": { "application/problem+json": { "schema": { "$ref": "#/components/schemas/ProblemDetails" } } } }
        }
      }
    },
    "/sources/{id}": {
      "get": {
        "operationId": "GetSource",
        "summary": "GetSource (query, spec extension)",
        "tags": ["queries"],
          "parameters": [ { "name": "id", "in": "path", "required": true, "schema": { "type": "string" } } ],
        "responses": {
          "200": { "description": "Success", "content": { "application/json": { "schema": { "$ref": "#/components/schemas/Source" } } } },
          "401": { "description": "unauthorized", "content": { "application/problem+json": { "schema": { "$ref": "#/components/schemas/ProblemDetails" } } } },
          "403": { "description": "forbidden", "content": { "application/problem+json": { "schema": { "$ref": "#/components/schemas/ProblemDetails" } } } },
          "404": { "description": "not_found", "content": { "application/problem+json": { "schema": { "$ref": "#/components/schemas/ProblemDetails" } } } }
        }
      }
    },
    "/problems/{problemId}/sources": {
      "get": {
        "operationId": "ListSourcesForProblem",
        "summary": "ListSourcesForProblem (query, spec extension)",
        "tags": ["queries"],
          "parameters": [ { "name": "problemId", "in": "path", "required": true, "schema": { "type": "string" } } ],
        "responses": {
          "200": { "description": "Success", "content": { "application/json": { "schema": { "type": "object", "properties": { "items": { "type": "array", "items": { "$ref": "#/components/schemas/Source" } }, "nextCursor": { "type": ["string", "null"] } }, "required": ["items"] } } } },
          "401": { "description": "unauthorized", "content": { "application/problem+json": { "schema": { "$ref": "#/components/schemas/ProblemDetails" } } } },
          "403": { "description": "forbidden", "content": { "application/problem+json": { "schema": { "$ref": "#/components/schemas/ProblemDetails" } } } }
        }
      }
    },
    "/problems": {
      "post": {
        "operationId": "CreateProblem",
        "summary": "CreateProblem (command)",
        "tags": [
          "commands"
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/CreateProblemCommand"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Success",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Problem"
                }
              }
            }
          },
          "401": {
            "description": "unauthorized",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "409": {
            "description": "idempotency_conflict",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "422": {
            "description": "validation_failed",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "429": {
            "description": "Rate limit exceeded",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          }
        },
        "security": [
          {
            "bearerAuth": []
          }
        ]
      }
    },
    "/studios": {
      "post": {
        "operationId": "CreateStudio",
        "summary": "CreateStudio (command)",
        "tags": [
          "commands"
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/CreateStudioCommand"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Success",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Studio"
                }
              }
            }
          },
          "401": {
            "description": "unauthorized",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "409": {
            "description": "idempotency_conflict",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "422": {
            "description": "validation_failed",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "429": {
            "description": "Rate limit exceeded",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          }
        },
      }
    },
    "/studios/{id}/sessions": {
      "post": {
        "operationId": "CommitSession",
        "summary": "CommitSession (command)",
        "tags": [
          "commands"
        ],
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/CommitSessionCommand"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Success",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "id": {
                      "type": "string"
                    }
                  },
                  "required": [
                    "id"
                  ]
                }
              }
            }
          },
          "401": {
            "description": "unauthorized",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "404": {
            "description": "not_found",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "422": {
            "description": "validation_failed",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "429": {
            "description": "Rate limit exceeded",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          }
        },
      }
    },
    "/claims": {
      "post": {
        "operationId": "ProposeClaim",
        "summary": "ProposeClaim (command)",
        "tags": [
          "commands"
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/ProposeClaimCommand"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Success",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Claim"
                }
              }
            }
          },
          "401": {
            "description": "unauthorized",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "409": {
            "description": "idempotency_conflict",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "422": {
            "description": "validation_failed",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "429": {
            "description": "Rate limit exceeded",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          }
        },
        "security": [
          {
            "bearerAuth": []
          }
        ]
      }
    },
    "/claims/{id}/submit": {
      "post": {
        "operationId": "SubmitClaimForVerification",
        "summary": "SubmitClaimForVerification (command)",
        "tags": [
          "commands"
        ],
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SubmitClaimForVerificationCommand"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Success",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Claim"
                }
              }
            }
          },
          "401": {
            "description": "unauthorized",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "403": {
            "description": "forbidden",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "404": {
            "description": "not_found",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "409": {
            "description": "version_conflict",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "412": {
            "description": "precondition_failed",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "429": {
            "description": "Rate limit exceeded",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          }
        },
        "security": [
          {
            "bearerAuth": []
          }
        ]
      }
    },
    "/claims/{id}/verify": {
      "post": {
        "operationId": "VerifyClaim",
        "summary": "VerifyClaim (command)",
        "tags": [
          "commands"
        ],
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/VerifyClaimCommand"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Success",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Claim"
                }
              }
            }
          },
          "401": {
            "description": "unauthorized",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "403": {
            "description": "forbidden",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "404": {
            "description": "not_found",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "409": {
            "description": "version_conflict",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "412": {
            "description": "precondition_failed",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "429": {
            "description": "Rate limit exceeded",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          }
        },
        "security": [
          {
            "bearerAuth": []
          }
        ]
      }
    },
    "/claims/{id}/contest": {
      "post": {
        "operationId": "ContestClaim",
        "summary": "ContestClaim (command)",
        "tags": [
          "commands"
        ],
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/ContestClaimCommand"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Success",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Claim"
                }
              }
            }
          },
          "401": {
            "description": "unauthorized",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "403": {
            "description": "forbidden",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "404": {
            "description": "not_found",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "409": {
            "description": "version_conflict",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "412": {
            "description": "precondition_failed",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "429": {
            "description": "Rate limit exceeded",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          }
        },
        "security": [
          {
            "bearerAuth": []
          }
        ]
      }
    },
    "/claims/{id}/refute": {
      "post": {
        "operationId": "RefuteClaim",
        "summary": "RefuteClaim (command)",
        "tags": [
          "commands"
        ],
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/RefuteClaimCommand"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Success",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Claim"
                }
              }
            }
          },
          "401": {
            "description": "unauthorized",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "403": {
            "description": "forbidden",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "404": {
            "description": "not_found",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "409": {
            "description": "version_conflict",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "412": {
            "description": "precondition_failed",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "429": {
            "description": "Rate limit exceeded",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          }
        },
        "security": [
          {
            "bearerAuth": []
          }
        ]
      }
    },
    "/claims/{id}/supersede": {
      "post": {
        "operationId": "SupersedeClaim",
        "summary": "SupersedeClaim (command)",
        "tags": [
          "commands"
        ],
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SupersedeClaimCommand"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Success",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Claim"
                }
              }
            }
          },
          "401": {
            "description": "unauthorized",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "403": {
            "description": "forbidden",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "404": {
            "description": "not_found",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "409": {
            "description": "version_conflict",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "412": {
            "description": "precondition_failed",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "429": {
            "description": "Rate limit exceeded",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          }
        },
        "security": [
          {
            "bearerAuth": []
          }
        ]
      }
    },
    "/claims/{id}/retract": {
      "post": {
        "operationId": "RetractClaim",
        "summary": "RetractClaim (command)",
        "tags": [
          "commands"
        ],
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/RetractClaimCommand"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Success",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Claim"
                }
              }
            }
          },
          "401": {
            "description": "unauthorized",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "403": {
            "description": "forbidden",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "404": {
            "description": "not_found",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "409": {
            "description": "version_conflict",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "412": {
            "description": "precondition_failed",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "429": {
            "description": "Rate limit exceeded",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          }
        },
        "security": [
          {
            "bearerAuth": []
          }
        ]
      }
    },
    "/questions": {
      "post": {
        "operationId": "AskQuestion",
        "summary": "AskQuestion (command)",
        "tags": [
          "commands"
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/AskQuestionCommand"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Success",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Question"
                }
              }
            }
          },
          "401": {
            "description": "unauthorized",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "409": {
            "description": "idempotency_conflict",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "422": {
            "description": "validation_failed",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "429": {
            "description": "Rate limit exceeded",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          }
        },
      }
    },
    "/questions/{id}/resolve": {
      "post": {
        "operationId": "ResolveQuestion",
        "summary": "ResolveQuestion (command)",
        "tags": [
          "commands"
        ],
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/ResolveQuestionCommand"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Success",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Question"
                }
              }
            }
          },
          "401": {
            "description": "unauthorized",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "403": {
            "description": "forbidden",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "404": {
            "description": "not_found",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "409": {
            "description": "version_conflict",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "412": {
            "description": "Precondition failed (malformed If-Match)",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "429": {
            "description": "Rate limit exceeded",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          }
        },
      }
    },
    "/problems/{id}": {
      "get": {
        "operationId": "GetProblem",
        "summary": "GetProblem (query)",
        "tags": [
          "queries"
        ],
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Success",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Problem"
                }
              }
            }
          },
          "401": {
            "description": "unauthorized",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "403": {
            "description": "forbidden",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "404": {
            "description": "not_found",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "429": {
            "description": "Rate limit exceeded",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          }
        },
        "security": [
          {
            "bearerAuth": []
          }
        ]
      }
    },
    "/claims/{id}": {
      "get": {
        "operationId": "GetClaim",
        "summary": "GetClaim (query)",
        "tags": [
          "queries"
        ],
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Success",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Claim"
                }
              }
            }
          },
          "401": {
            "description": "unauthorized",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "403": {
            "description": "forbidden",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "404": {
            "description": "not_found",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "429": {
            "description": "Rate limit exceeded",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          }
        },
        "security": [
          {
            "bearerAuth": []
          }
        ]
      }
    },
    "/problems/{problemId}/claims": {
      "get": {
        "operationId": "ListClaimsForProblem",
        "summary": "ListClaimsForProblem (query)",
        "tags": [
          "queries"
        ],
        "parameters": [
          {
            "name": "problemId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "ProblemId"
            }
          },
          {
            "name": "cursor",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string"
            },
            "description": "Opaque pagination cursor."
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 1,
              "maximum": 200,
              "default": 50
            },
            "description": "Page size."
          }
        ],
        "responses": {
          "200": {
            "description": "Success",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "items": {
                      "type": "array",
                      "items": {
                        "$ref": "#/components/schemas/Claim"
                      }
                    },
                    "nextCursor": {
                      "type": [
                        "string",
                        "null"
                      ]
                    }
                  },
                  "required": [
                    "items"
                  ]
                }
              }
            }
          },
          "401": {
            "description": "unauthorized",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "403": {
            "description": "forbidden",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "429": {
            "description": "Rate limit exceeded",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          }
        },
      }
    },
    "/problems/{problemId}/studios": {
      "get": {
        "operationId": "ListStudiosForProblem",
        "summary": "ListStudiosForProblem (query)",
        "tags": [
          "queries"
        ],
        "parameters": [
          {
            "name": "problemId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "ProblemId"
            }
          },
          {
            "name": "cursor",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string"
            },
            "description": "Opaque pagination cursor."
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 1,
              "maximum": 100,
              "default": 25
            },
            "description": "Page size."
          }
        ],
        "responses": {
          "200": {
            "description": "Success",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "items": {
                      "type": "array",
                      "items": {
                        "$ref": "#/components/schemas/Studio"
                      }
                    },
                    "nextCursor": {
                      "type": [
                        "string",
                        "null"
                      ]
                    }
                  },
                  "required": [
                    "items"
                  ]
                }
              }
            }
          },
          "401": {
            "description": "unauthorized",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "403": {
            "description": "forbidden",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          },
          "429": {
            "description": "Rate limit exceeded",
            "content": {
              "application/problem+json": {
                "schema": {
                  "$ref": "#/components/schemas/ProblemDetails"
                }
              }
            }
          }
        },
      }
    }
  },
  "components": {
    "schemas": {
      "ProblemDetails": {
        "type": "object",
        "additionalProperties": true,
        "properties": {
          "type": {
            "type": "string",
            "format": "uri",
            "description": "URI reference identifying the error class."
          },
          "title": {
            "type": "string",
            "description": "Stable, human-readable error class."
          },
          "status": {
            "type": "integer",
            "description": "HTTP status code."
          },
          "detail": {
            "type": "string",
            "description": "Human-readable explanation specific to this occurrence. For the human reviewer only — an agent branches on `code`, `law` and `violations[]`, never on this string."
          },
          "instance": {
            "type": "string",
            "description": "Request or trace identifier."
          },
          "code": {
            "type": "string",
            "enum": [
              "ER:VAL",
              "ER:REF",
              "ER:NFD",
              "ER:VER",
              "ER:DUP",
              "ER:IDM",
              "ER:PRE",
              "ER:STATE",
              "ER:RATE",
              "ER:LSE",
              "ER:AUTH",
              "ER:FBD",
              "ER:EXT",
              "ER:NIMP",
              "ER:INT"
            ]
          },
          "retryable": {
            "type": "boolean"
          },
          "retryAfter": {
            "type": "integer",
            "minimum": 0
          },
          "law": {
            "type": [
              "string",
              "null"
            ],
            "description": "The governing FRAME invariant the write violated — an enforced-invariant id (`C2` the Verification Law, `C5` the acyclic claim DAG), an ADR rule id (`ADR-0003:claim-transition-matrix`), or `reference-policy:STRICT`. Null when the rejection is not governed by a named law."
          },
          "violations": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "properties": {
                "path": {
                  "type": "string",
                  "description": "JSON Pointer into the request body."
                },
                "value": {
                  "description": "The offending value."
                },
                "rule": {
                  "type": "string",
                  "description": "Stable identifier of the constraint that rejected the write (e.g. `claim-transition-matrix`, `claim-dag-acyclic`, `falsifier-admission`). Branch on this, not on `expected`."
                },
                "expected": {
                  "type": "string",
                  "description": "The constraint, stated for the human reviewer."
                },
                "allowed": {
                  "type": "array",
                  "items": {
                    "type": "string"
                  },
                  "description": "The legal target values, when the rule defines a closed set. An empty array means the current state is terminal — no target is reachable."
                },
                "policy": {
                  "type": "string",
                  "enum": [
                    "STRICT",
                    "ADVISORY"
                  ]
                }
              },
              "required": [
                "path",
                "rule"
              ]
            }
          },
          "remediation": {
            "type": "object",
            "additionalProperties": true,
            "description": "The next step, keyed by `action`. Perform it, then retry iff `retryable`.",
            "properties": {
              "action": {
                "type": "string",
                "enum": [
                  "correct_field",
                  "create_referent",
                  "create_or_fix_id",
                  "reread_retry",
                  "use_existing",
                  "new_idempotency_key",
                  "legal_transition",
                  "wait_retry",
                  "reauthenticate",
                  "escalate",
                  "backoff_retry",
                  "abandon",
                  "add_evidence",
                  "record_verification",
                  "dispose_claim",
                  "resolve_conflict",
                  "raise_strength",
                  "supersede_instead"
                ]
              },
              "allowed": {
                "type": "array",
                "items": {
                  "type": "string"
                },
                "description": "For `legal_transition`: the reachable target states. Empty means terminal."
              }
            },
            "required": [
              "action"
            ]
          }
        },
        "required": [
          "type",
          "title",
          "status"
        ],
        "description": "RFC 9457 problem+json error envelope with FRAME agent-actionable extensions."
      },
      "CreateFactCommand": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "problemId": { "type": "string" },
          "kind": { "$ref": "#/components/schemas/FactKind" },
          "statement": { "type": "string" },
          "formalExpression": { "type": "string" },
          "domainContext": { "type": "string", "maxLength": 300 },
          "sourceDescription": { "type": "string" }
        },
        "required": ["problemId", "kind", "statement", "domainContext"],
        "description": "CreateFact command input (spec extension)."
      },
      "CreateSourceCommand": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "problemId": { "type": "string" },
          "kind": { "$ref": "#/components/schemas/SourceKind" },
          "citation": { "type": "string" },
          "identifier": { "type": "string", "maxLength": 300 },
          "reliability": { "$ref": "#/components/schemas/SourceReliability" },
          "note": { "type": "string" }
        },
        "required": ["problemId", "kind", "citation", "reliability"],
        "description": "CreateSource command input (spec extension)."
      },
      "Problem": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "id": {
            "type": "string",
            "description": "Server-generated surrogate identifier."
          },
          "title": {
            "type": "string"
          },
          "domain": {
            "type": "string"
          },
          "target": {
            "type": "string"
          },
          "createdAt": {
            "type": "string",
            "format": "date-time"
          },
          "updatedAt": {
            "type": "string",
            "format": "date-time"
          },
          "version": {
            "type": "integer",
            "description": "Optimistic-concurrency row version."
          }
        },
        "required": [
          "id",
          "title",
          "domain",
          "target",
          "createdAt",
          "updatedAt",
          "version"
        ],
        "description": "Root epistemic object."
      },
      "FactKind": {
        "type": "string",
        "enum": [
          "given",
          "definitional",
          "constraint",
          "derived"
        ],
        "title": "FactKind"
      },
      "SourceKind": {
        "type": "string",
        "enum": [
          "peer_reviewed_paper",
          "preprint",
          "textbook",
          "review_article",
          "numerical_simulation",
          "dataset",
          "web_resource",
          "personal_derivation",
          "other"
        ],
        "title": "SourceKind"
      },
      "SourceReliability": {
        "type": "string",
        "enum": [
          "authoritative",
          "standard",
          "indicative",
          "unvetted"
        ],
        "title": "SourceReliability"
      },
      "ClaimKind": {
        "type": "string",
        "enum": [
          "empirical",
          "structural",
          "functional",
          "algebraic",
          "novelty",
          "existence",
          "impossibility",
          "conditional",
          "methodological"
        ],
        "title": "ClaimKind"
      },
      "ConfidenceLevel": {
        "type": "string",
        "enum": [
          "high",
          "medium",
          "low"
        ],
        "title": "ConfidenceLevel"
      },
      "LifecycleState": {
        "type": "string",
        "enum": [
          "proposed",
          "under_verification",
          "supported",
          "verified",
          "contested",
          "refuted",
          "superseded",
          "retracted",
          "quarantined",
          "stale",
          "archived"
        ],
        "title": "LifecycleState"
      },
      "QuestionPriority": {
        "type": "string",
        "enum": [
          "blocking",
          "high",
          "medium",
          "low"
        ],
        "title": "QuestionPriority"
      },
      "QuestionStatus": {
        "type": "string",
        "enum": [
          "open",
          "resolved",
          "deferred"
        ],
        "title": "QuestionStatus"
      },
      "VerificationForce": {
        "type": "string",
        "enum": [
          "sufficient",
          "necessary_only",
          "refuting",
          "inconclusive"
        ],
        "title": "VerificationForce"
      },
      "VerificationOutcome": {
        "type": "string",
        "enum": [
          "pass",
          "fail",
          "error",
          "timeout"
        ],
        "title": "VerificationOutcome"
      },
      "VerificationRecord": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "force": {
            "$ref": "#/components/schemas/VerificationForce"
          },
          "outcome": {
            "$ref": "#/components/schemas/VerificationOutcome"
          }
        },
        "required": [
          "force",
          "outcome"
        ]
      },
      "ProblemFragment": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "problemId": {
            "type": "string",
            "format": "ProblemId"
          },
          "content": {
            "type": "string"
          },
          "ordering": {
            "type": "integer"
          },
          "createdAt": {
            "type": "string",
            "format": "date-time"
          }
        },
        "required": [
          "problemId",
          "content",
          "ordering",
          "createdAt"
        ],
        "description": "Pre-fragmented problem input."
      },
      "Studio": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "id": {
            "type": "string",
            "description": "Server-generated surrogate identifier."
          },
          "problemId": {
            "type": "string",
            "format": "ProblemId"
          },
          "name": {
            "type": "string"
          },
          "goal": {
            "type": "string"
          },
          "strategy": {
            "type": "string"
          },
          "defaultModel": {
            "type": "string"
          },
          "defaultBudget": {
            "type": "integer"
          },
          "status": {
            "type": "string"
          },
          "createdAt": {
            "type": "string",
            "format": "date-time"
          },
          "updatedAt": {
            "type": "string",
            "format": "date-time"
          },
          "version": {
            "type": "integer",
            "description": "Optimistic-concurrency row version."
          }
        },
        "required": [
          "problemId",
          "name",
          "goal",
          "status",
          "createdAt",
          "updatedAt",
          "version"
        ],
        "description": "A workspace over a problem."
      },
      "Session": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "studioId": {
            "type": "string",
            "format": "StudioId"
          },
          "fragmentId": {
            "type": "string",
            "format": "FragmentId"
          },
          "sessionFile": {
            "type": "string"
          },
          "finalAnswer": {
            "type": "string"
          },
          "expectedAnswer": {
            "type": "string"
          },
          "notes": {
            "type": "string"
          },
          "toolClasses": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "createdAt": {
            "type": "string",
            "format": "date-time"
          }
        },
        "required": [
          "studioId",
          "sessionFile",
          "createdAt"
        ],
        "description": "One reasoning pass committed into a studio."
      },
      "Fact": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "id": {
            "type": "string",
            "description": "Server-generated surrogate identifier."
          },
          "problemId": {
            "type": "string",
            "format": "ProblemId"
          },
          "kind": {
            "$ref": "#/components/schemas/FactKind"
          },
          "statement": {
            "type": "string"
          },
          "formalExpression": {
            "type": "string"
          },
          "domainContext": {
            "type": "string"
          },
          "sourceDescription": {
            "type": "string"
          },
          "createdAt": {
            "type": "string",
            "format": "date-time"
          },
          "updatedAt": {
            "type": "string",
            "format": "date-time"
          },
          "version": {
            "type": "integer",
            "description": "Optimistic-concurrency row version."
          }
        },
        "required": [
          "id",
          "problemId",
          "kind",
          "statement",
          "domainContext",
          "createdAt",
          "updatedAt",
          "version"
        ],
        "description": "Established-knowledge layer."
      },
      "Source": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "id": {
            "type": "string",
            "description": "Server-generated surrogate identifier."
          },
          "tenantId": {
            "type": "string",
            "description": "ADR-0034: the owning tenant. Server-set from the credential and never writable; the query handler serializes the whole row, so this was returned and undeclared — and a non-strict consumer schema dropped it without a word."
          },
          "problemId": {
            "type": "string",
            "format": "ProblemId"
          },
          "kind": {
            "$ref": "#/components/schemas/SourceKind"
          },
          "citation": {
            "type": "string"
          },
          "identifier": {
            "type": "string"
          },
          "reliability": {
            "$ref": "#/components/schemas/SourceReliability"
          },
          "note": {
            "type": "string"
          },
          "createdAt": {
            "type": "string",
            "format": "date-time"
          },
          "updatedAt": {
            "type": "string",
            "format": "date-time"
          }
        },
        "required": [
          "id",
          "problemId",
          "kind",
          "citation",
          "reliability",
          "createdAt",
          "updatedAt"
        ],
        "description": "Citation / evidence backing a problem."
      },
      "Claim": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "id": {
            "type": "string",
            "description": "Server-generated surrogate identifier."
          },
          "problemId": {
            "type": "string",
            "format": "ProblemId"
          },
          "statement": {
            "type": "string"
          },
          "formalExpression": {
            "type": "string"
          },
          "domainContext": {
            "type": "string"
          },
          "kind": {
            "$ref": "#/components/schemas/ClaimKind"
          },
          "confidence": {
            "$ref": "#/components/schemas/ConfidenceLevel"
          },
          "lifecycleState": {
            "$ref": "#/components/schemas/LifecycleState"
          },
          "supersededById": {
            "type": "string",
            "format": "ClaimId"
          },
          "verifications": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/VerificationRecord"
            }
          },
          "createdAt": {
            "type": "string",
            "format": "date-time"
          },
          "updatedAt": {
            "type": "string",
            "format": "date-time"
          },
          "version": {
            "type": "integer",
            "description": "Optimistic-concurrency row version."
          }
        },
        "required": [
          "problemId",
          "statement",
          "domainContext",
          "kind",
          "confidence",
          "lifecycleState",
          "createdAt",
          "updatedAt",
          "version"
        ],
        "description": "Assertion layer; state driven by the v3 transition ledger."
      },
      "Question": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "id": {
            "type": "string",
            "description": "Server-generated surrogate identifier."
          },
          "problemId": {
            "type": "string",
            "format": "ProblemId"
          },
          "question": {
            "type": "string"
          },
          "priority": {
            "$ref": "#/components/schemas/QuestionPriority"
          },
          "status": {
            "$ref": "#/components/schemas/QuestionStatus"
          },
          "suggestedApproach": {
            "type": "string"
          },
          "createdAt": {
            "type": "string",
            "format": "date-time"
          },
          "updatedAt": {
            "type": "string",
            "format": "date-time"
          },
          "version": {
            "type": "integer",
            "description": "Optimistic-concurrency row version."
          }
        },
        "required": [
          "problemId",
          "question",
          "priority",
          "status",
          "createdAt",
          "updatedAt",
          "version"
        ],
        "description": "Open uncertainty to resolve."
      },
      "CreateProblemCommand": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "title": { "type": "string", "maxLength": 300 },
          "domain": { "type": "string", "maxLength": 300 },
          "target": { "type": "string" }
        },
        "required": ["title", "domain", "target"],
        "description": "CreateProblem command input."
      },
      "CreateStudioCommand": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "problemId": { "type": "string" },
          "name": { "type": "string", "maxLength": 300 },
          "goal": { "type": "string" },
          "strategy": { "type": "string", "maxLength": 300 },
          "defaultModel": { "type": "string", "maxLength": 300 },
          "defaultBudget": { "type": "integer" },
          "status": { "type": "string", "maxLength": 300, "default": "active" }
        },
        "required": ["problemId", "name", "goal"],
        "description": "CreateStudio command input."
      },
      "CommitSessionCommand": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "studioId": {
            "type": "string",
            "format": "StudioId"
          },
          "sessionFile": {
            "type": "string"
          }
        },
        "required": [
          "studioId",
          "sessionFile"
        ],
        "description": "CommitSession command input."
      },
      "ProposeClaimCommand": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "problemId": { "type": "string" },
          "statement": { "type": "string" },
          "formalExpression": { "type": "string" },
          "domainContext": { "type": "string", "maxLength": 300 },
          "kind": { "$ref": "#/components/schemas/ClaimKind" },
          "confidence": { "$ref": "#/components/schemas/ConfidenceLevel" },
          "lifecycleState": { "$ref": "#/components/schemas/LifecycleState", "default": "proposed" }
        },
        "required": ["problemId", "statement", "domainContext", "kind", "confidence"],
        "description": "ProposeClaim command input."
      },
      "SubmitClaimForVerificationCommand": {
        "type": "object",
        "additionalProperties": false,
        "properties": {},
        "description": "SubmitClaimForVerification command input."
      },
      "VerifyClaimCommand": {
        "type": "object",
        "additionalProperties": false,
        "properties": {},
        "description": "VerifyClaim command input."
      },
      "ContestClaimCommand": {
        "type": "object",
        "additionalProperties": false,
        "properties": {},
        "description": "ContestClaim command input."
      },
      "RefuteClaimCommand": {
        "type": "object",
        "additionalProperties": false,
        "properties": {},
        "description": "RefuteClaim command input."
      },
      "SupersedeClaimCommand": {
        "type": "object",
        "additionalProperties": false,
        "properties": {},
        "description": "SupersedeClaim command input."
      },
      "RetractClaimCommand": {
        "type": "object",
        "additionalProperties": false,
        "properties": {},
        "description": "RetractClaim command input."
      },
      "AskQuestionCommand": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "problemId": { "type": "string" },
          "question": { "type": "string" },
          "priority": { "$ref": "#/components/schemas/QuestionPriority" },
          "status": { "$ref": "#/components/schemas/QuestionStatus", "default": "open" },
          "suggestedApproach": { "type": "string" }
        },
        "required": ["problemId", "question", "priority"],
        "description": "AskQuestion command input."
      },
      "ResolveQuestionCommand": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "questionId": {
            "type": "string",
            "format": "QuestionId"
          }
        },
        "required": [
          "questionId"
        ],
        "description": "ResolveQuestion command input."
      },
      "GetProblemQuery": {
        "type": "object",
        "additionalProperties": false,
        "properties": {},
        "description": "GetProblem query parameters."
      },
      "GetClaimQuery": {
        "type": "object",
        "additionalProperties": false,
        "properties": {},
        "description": "GetClaim query parameters."
      },
      "ListClaimsForProblemQuery": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "problemId": {
            "type": "string",
            "format": "ProblemId"
          }
        },
        "required": [
          "problemId"
        ],
        "description": "ListClaimsForProblem query parameters."
      },
      "ListStudiosForProblemQuery": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "problemId": {
            "type": "string",
            "format": "ProblemId"
          }
        },
        "required": [
          "problemId"
        ],
        "description": "ListStudiosForProblem query parameters."
      }
    },
    "securitySchemes": {
      "bearerAuth": {
        "type": "http",
        "scheme": "bearer",
        "bearerFormat": "JWT",
        "description": "Bearer JWT token"
      },
      "apiKeyAuth": {
        "type": "apiKey",
        "in": "header",
        "name": "x-api-key",
        "description": "Tenant-scoped API key"
      }
    }
  },
  "security": [
    {
      "bearerAuth": []
    },
    {
      "apiKeyAuth": []
    }
  ]
} as const;

const adminPaths = openapi.paths as unknown as Record<string, unknown>;
const problemResponse = {
  "description": "problem+json error",
  "content": {
    "application/problem+json": {
      "schema": { "$ref": "#/components/schemas/ProblemDetails" },
    },
  },
};

adminPaths["/admin/tenants"] = {
  "post": {
    "operationId": "ProvisionTenant",
    "summary": "Provision a SaaS tenant",
    "tags": ["tenant-admin"],
    "security": [{ "bearerAuth": [] }],
    "requestBody": {
      "required": true,
      "content": {
        "application/json": {
          "schema": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "id": { "type": "string" },
              "name": { "type": "string" },
              "plan": { "type": "string", "default": "free" },
              "ownerUserId": { "type": "string" },
              "issueOwnerApiKey": { "type": "boolean", "default": true },
            },
            "required": ["name"],
          },
        },
      },
    },
    "responses": {
      "201": { "description": "Tenant provisioned" },
      "401": problemResponse,
      "403": problemResponse,
      "409": problemResponse,
      "422": problemResponse,
    },
  },
};

adminPaths["/admin/tenants/{id}/suspend"] = {
  "post": {
    "operationId": "SuspendTenant",
    "summary": "Suspend a SaaS tenant",
    "tags": ["tenant-admin"],
    "security": [{ "bearerAuth": [] }],
    "parameters": [{ "name": "id", "in": "path", "required": true, "schema": { "type": "string" } }],
    "responses": {
      "200": { "description": "Tenant suspended" },
      "401": problemResponse,
      "403": problemResponse,
      "404": problemResponse,
    },
  },
};

adminPaths["/admin/tenants/{id}/usage"] = {
  "get": {
    "operationId": "GetTenantUsage",
    "summary": "Summarize tenant API-call usage",
    "tags": ["tenant-admin"],
    "security": [{ "bearerAuth": [] }],
    "parameters": [{ "name": "id", "in": "path", "required": true, "schema": { "type": "string" } }],
    "responses": {
      "200": {
        "description": "Tenant usage summary",
        "content": {
          "application/json": {
            "schema": {
              "type": "object",
              "additionalProperties": false,
              "properties": {
                "tenantId": { "type": "string" },
                "totals": {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "apiCalls": { "type": "integer", "minimum": 0 },
                    "externalReasoningCalls": { "type": "integer", "minimum": 0 },
                    "externalReasoningCostCents": { "type": "integer", "minimum": 0 },
                  },
                  "required": ["apiCalls", "externalReasoningCalls", "externalReasoningCostCents"],
                },
                "byStatus": {
                  "type": "object",
                  "additionalProperties": { "type": "integer", "minimum": 0 },
                },
                "operations": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "additionalProperties": false,
                    "properties": {
                      "operation": { "type": "string" },
                      "count": { "type": "integer", "minimum": 0 },
                      "statuses": {
                        "type": "object",
                        "additionalProperties": { "type": "integer", "minimum": 0 },
                      },
                    },
                    "required": ["operation", "count", "statuses"],
                  },
                },
                "externalReasoning": {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "byService": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "additionalProperties": false,
                        "properties": {
                          "service": { "type": "string" },
                          "count": { "type": "integer", "minimum": 0 },
                          "estimatedCostCents": { "type": "integer", "minimum": 0 },
                          "statuses": { "type": "object", "additionalProperties": { "type": "integer", "minimum": 0 } },
                        },
                        "required": ["service", "count", "estimatedCostCents", "statuses"],
                      },
                    },
                  },
                  "required": ["byService"],
                },
              },
              "required": ["tenantId", "totals", "byStatus", "operations", "externalReasoning"],
            },
          },
        },
      },
      "401": problemResponse,
      "403": problemResponse,
      "404": problemResponse,
    },
  },
};

adminPaths["/admin/tenants/{id}/recovery-policy"] = {
  "get": {
    "operationId": "GetTenantRecoveryPolicy",
    "summary": "Read tenant backup and disaster-recovery targets",
    "tags": ["tenant-admin"],
    "security": [{ "bearerAuth": [] }],
    "parameters": [{ "name": "id", "in": "path", "required": true, "schema": { "type": "string" } }],
    "responses": {
      "200": {
        "description": "Tenant recovery policy",
        "content": {
          "application/json": {
            "schema": {
              "type": "object",
              "additionalProperties": false,
              "properties": {
                "tenantId": { "type": "string" },
                "backup": {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "pitrRequired": { "type": "boolean", "const": true },
                    "backupExpiryWindowDays": { "type": "integer", "minimum": 0, "default": 30 },
                    "rpoMinutes": { "type": "integer", "minimum": 0, "default": 15 },
                    "rtoMinutes": { "type": "integer", "minimum": 0, "default": 240 },
                    "restoreDrillIntervalDays": { "type": "integer", "minimum": 0, "default": 90 },
                  },
                  "required": [
                    "pitrRequired",
                    "backupExpiryWindowDays",
                    "rpoMinutes",
                    "rtoMinutes",
                    "restoreDrillIntervalDays",
                  ],
                },
                "enforcement": { "type": "string", "enum": ["advisory", "enforced"] },
                "source": { "type": "string", "enum": ["platform_default", "tenant_override"] },
              },
              "required": ["tenantId", "backup", "enforcement", "source"],
            },
          },
        },
      },
      "401": problemResponse,
      "403": problemResponse,
      "404": problemResponse,
    },
  },
  "put": {
    "operationId": "SetTenantRecoveryPolicy",
    "summary": "Record advisory per-tenant recovery targets",
    "tags": ["tenant-admin"],
    "security": [{ "bearerAuth": [] }],
    "parameters": [{ "name": "id", "in": "path", "required": true, "schema": { "type": "string" } }],
    "requestBody": {
      "required": false,
      "content": {
        "application/json": {
          "schema": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "rpoMinutes": { "type": "integer", "minimum": 1 },
              "rtoMinutes": { "type": "integer", "minimum": 1 },
              "backupExpiryWindowDays": { "type": "integer", "minimum": 1 },
              "restoreDrillIntervalDays": { "type": "integer", "minimum": 1 },
              "enforcement": { "type": "string", "const": "advisory", "default": "advisory" },
            },
          },
        },
      },
    },
    "responses": {
      "200": { "description": "Effective recovery policy after the advisory update" },
      "401": problemResponse,
      "403": problemResponse,
      "404": problemResponse,
      "422": problemResponse,
      "501": problemResponse,
    },
  },
};

adminPaths["/admin/tenants/{id}/model-configs/{service}"] = {
  "put": {
    "operationId": "UpsertTenantModelConfig",
    "summary": "Configure a tenant external service endpoint (reasoning or citation source)",
    "description":
      "Stores a per-tenant endpoint for an external service. Reasoning services: canonical_extractor, " +
      "owl_reasoner. Citation source systems (consulted by quotation resolve and the sweep's recheck " +
      "phase BEFORE the process-wide env hooks): doc_ray — endpointUrl is the managed MCP surface, " +
      "env[apiKeyEnvVar] its Bearer token (the DOC_RAY_MCP_* pair, per tenant); scrapper — endpointUrl " +
      "is the REST base, and when apiKeyEnvVar is set the resolved secret travels on authHeaderName " +
      "(default authorization, as a Bearer). The API stores the ENV VAR NAME, never the secret. A row " +
      "with enabled=false is ignored (env fallback applies).",
    "tags": ["tenant-admin"],
    "security": [{ "bearerAuth": [] }],
    "parameters": [
      { "name": "id", "in": "path", "required": true, "schema": { "type": "string" } },
      {
        "name": "service",
        "in": "path",
        "required": true,
        "schema": { "type": "string", "enum": ["canonical_extractor", "owl_reasoner", "doc_ray", "scrapper"] },
      },
    ],
    "requestBody": {
      "required": true,
      "content": {
        "application/json": {
          "schema": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "endpointUrl": { "type": "string", "format": "uri" },
              "apiKeyEnvVar": { "type": "string" },
              "authHeaderName": { "type": "string", "default": "authorization" },
              "enabled": { "type": "boolean", "default": true },
            },
            "required": ["endpointUrl"],
          },
        },
      },
    },
    "responses": {
      "200": {
        "description": "Tenant model config upserted",
        "content": {
          "application/json": {
            "schema": {
              "type": "object",
              "additionalProperties": false,
              "properties": {
                "id": { "type": "string" },
                "tenantId": { "type": "string" },
                "service": { "type": "string", "enum": ["canonical_extractor", "owl_reasoner", "doc_ray", "scrapper"] },
                "endpointUrl": { "type": "string", "format": "uri" },
                "authHeaderName": { "type": "string" },
                "apiKeyConfigured": { "type": "boolean" },
                "enabled": { "type": "boolean" },
                "createdAt": { "type": "string", "format": "date-time" },
                "updatedAt": { "type": "string", "format": "date-time" },
              },
              "required": ["id", "tenantId", "service", "endpointUrl", "authHeaderName", "apiKeyConfigured", "enabled"],
            },
          },
        },
      },
      "401": problemResponse,
      "403": problemResponse,
      "404": problemResponse,
      "422": problemResponse,
    },
  },
};

adminPaths["/admin/tenants/{id}/offboard"] = {
  "post": {
    "operationId": "OffboardTenant",
    "summary": "Offboard and erase a SaaS tenant",
    "tags": ["tenant-admin"],
    "security": [{ "bearerAuth": [] }],
    "parameters": [{ "name": "id", "in": "path", "required": true, "schema": { "type": "string" } }],
    "responses": {
      "200": {
        "description": "Tenant offboarded",
        "content": {
          "application/json": {
            "schema": {
              "type": "object",
              "additionalProperties": false,
              "properties": {
                "id": { "type": "string" },
                "status": { "type": "string", "const": "offboarded" },
                "deletionCertificate": {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "id": { "type": "string" },
                    "tenantId": { "type": "string" },
                    "tenantName": { "type": "string" },
                    "requestedBy": { "type": ["string", "null"] },
                    "status": { "type": "string", "const": "completed" },
                    "deletedAt": { "type": "string", "format": "date-time" },
                    "backupExpiresAt": { "type": "string", "format": "date-time" },
                    "backupExpiryWindowDays": { "type": "integer", "minimum": 0, "default": 30 },
                    "verificationSummary": {
                      "type": "object",
                      "additionalProperties": true,
                      "properties": {
                        "sqlResidualRows": { "type": "integer", "minimum": 0 },
                        "sqlResidualRowsByTable": {
                          "type": "object",
                          "additionalProperties": { "type": "integer", "minimum": 0 },
                        },
                        "graphDeletion": {
                          "type": "object",
                          "additionalProperties": false,
                          "properties": {
                            "configured": { "type": "boolean" },
                            "skipped": { "type": "boolean" },
                            "attempted": { "type": "integer", "minimum": 0 },
                            "deleted": { "type": "integer", "minimum": 0 },
                            "failed": { "type": "integer", "minimum": 0 },
                            "problemGraphCount": { "type": "integer", "minimum": 0 },
                          },
                          "required": [
                            "configured",
                            "skipped",
                            "attempted",
                            "deleted",
                            "failed",
                            "problemGraphCount",
                          ],
                        },
                      },
                      "required": ["sqlResidualRows", "sqlResidualRowsByTable", "graphDeletion"],
                    },
                    "createdAt": { "type": "string", "format": "date-time" },
                  },
                  "required": [
                    "id",
                    "tenantId",
                    "tenantName",
                    "requestedBy",
                    "status",
                    "deletedAt",
                    "backupExpiresAt",
                    "backupExpiryWindowDays",
                    "verificationSummary",
                    "createdAt",
                  ],
                },
              },
              "required": ["id", "status", "deletionCertificate"],
            },
          },
        },
      },
      "401": problemResponse,
      "403": problemResponse,
      "404": problemResponse,
    },
  },
};

// ADR-0034: the admin control-plane operations declared `"200": { description }`
// and NO schema, so every consumer generated from this document typed the entire
// fleet surface as `unknown`. Path/method parity passed the whole time — it
// compares paths and methods, never shapes. These are the shapes the handlers in
// `src/application/tenancy/routes.ts` actually return.
const paginationBlock = {
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "limit": { "type": "integer", "minimum": 1 },
    "offset": { "type": "integer", "minimum": 0 },
    "total": { "type": "integer", "minimum": 0 },
  },
  "required": ["limit", "offset", "total"],
};
const tenantBlock = {
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "id": { "type": "string" },
    "name": { "type": "string" },
    "status": { "type": "string", "enum": ["active", "suspended", "offboarding"] },
    "plan": { "type": "string" },
    "createdAt": { "type": "string", "format": "date-time" },
    "updatedAt": { "type": "string", "format": "date-time" },
  },
  "required": ["id", "name", "status", "plan", "createdAt", "updatedAt"],
};
/** Mirrors `serializeApiKey` — the raw `key` appears at mint only, never in a list. */
const apiKeyBlock = {
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "id": { "type": "string" },
    "tenantId": { "type": "string" },
    "label": { "type": ["string", "null"] },
    "prefix": { "type": "string" },
    "createdAt": { "type": ["string", "null"], "format": "date-time" },
    "expiresAt": { "type": ["string", "null"], "format": "date-time" },
    "lastUsedAt": { "type": ["string", "null"], "format": "date-time" },
    "revokedAt": { "type": ["string", "null"], "format": "date-time" },
    "active": { "type": "boolean" },
  },
  "required": ["id", "tenantId", "label", "prefix", "active"],
};
/** Mirrors `serializeMembership`. */
const membershipBlock = {
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "id": { "type": "string" },
    "tenantId": { "type": "string" },
    "userId": { "type": "string" },
    "role": { "type": "string", "enum": ["admin", "researcher", "viewer"] },
    "createdAt": { "type": ["string", "null"], "format": "date-time" },
    "updatedAt": { "type": ["string", "null"], "format": "date-time" },
  },
  "required": ["id", "tenantId", "userId", "role"],
};
const jsonResponse = (description: string, schema: Record<string, unknown>) => ({
  "description": description,
  "content": { "application/json": { "schema": schema } },
});
const pagedResponse = (description: string, itemSchema: Record<string, unknown>) =>
  jsonResponse(description, {
    "type": "object",
    "additionalProperties": false,
    "properties": { "data": { "type": "array", "items": itemSchema }, "pagination": paginationBlock },
    "required": ["data", "pagination"],
  });

const idPathParam = { "name": "id", "in": "path", "required": true, "schema": { "type": "string" } };
const keyIdPathParam = { "name": "keyId", "in": "path", "required": true, "schema": { "type": "string" } };
const membershipIdPathParam = { "name": "membershipId", "in": "path", "required": true, "schema": { "type": "string" } };
const roleEnum = { "type": "string", "enum": ["admin", "researcher", "viewer"] };

(adminPaths["/admin/tenants"] as Record<string, unknown>)["get"] = {
  "operationId": "ListTenants",
  "summary": "List/enumerate tenants",
  "tags": ["tenant-admin"],
  "security": [{ "bearerAuth": [] }],
  "parameters": [
    { "name": "status", "in": "query", "required": false, "schema": { "type": "string", "enum": ["active", "suspended", "offboarding"] } },
    { "name": "plan", "in": "query", "required": false, "schema": { "type": "string" } },
    { "name": "q", "in": "query", "required": false, "schema": { "type": "string" } },
    { "name": "limit", "in": "query", "required": false, "schema": { "type": "integer", "minimum": 1, "maximum": 200, "default": 50 } },
    { "name": "offset", "in": "query", "required": false, "schema": { "type": "integer", "minimum": 0, "default": 0 } },
  ],
  "responses": { "200": pagedResponse("Paginated tenant list", tenantBlock), "401": problemResponse, "403": problemResponse, "422": problemResponse },
};

adminPaths["/admin/tenants/{id}"] = {
  "get": {
    "operationId": "GetTenant",
    "summary": "Read a tenant with infra summary counts",
    "tags": ["tenant-admin"],
    "security": [{ "bearerAuth": [] }],
    "parameters": [idPathParam],
    "responses": {
      "200": jsonResponse("Tenant detail", {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "tenant": tenantBlock,
          "summary": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "memberships": { "type": "integer", "minimum": 0 },
              "activeApiKeys": { "type": "integer", "minimum": 0 },
              "modelConfigs": { "type": "integer", "minimum": 0 },
            },
            "required": ["memberships", "activeApiKeys", "modelConfigs"],
          },
        },
        "required": ["tenant", "summary"],
      }),
      "401": problemResponse, "403": problemResponse, "404": problemResponse,
    },
  },
};

adminPaths["/admin/tenants/{id}/reactivate"] = {
  "post": {
    "operationId": "ReactivateTenant",
    "summary": "Reactivate a suspended tenant",
    "tags": ["tenant-admin"],
    "security": [{ "bearerAuth": [] }],
    "parameters": [idPathParam],
    "responses": { "200": { "description": "Tenant active" }, "401": problemResponse, "403": problemResponse, "404": problemResponse, "409": problemResponse },
  },
};

adminPaths["/admin/usage"] = {
  "get": {
    "operationId": "GetFleetUsage",
    "summary": "Fleet-wide usage rollup (interim: reads the prunable outbox)",
    "tags": ["tenant-admin"],
    "security": [{ "bearerAuth": [] }],
    "parameters": [
      { "name": "from", "in": "query", "required": false, "schema": { "type": "string", "format": "date" } },
      { "name": "to", "in": "query", "required": false, "schema": { "type": "string", "format": "date" } },
      { "name": "groupBy", "in": "query", "required": false, "schema": { "type": "string", "enum": ["tenant", "plan", "operation", "service"], "default": "tenant" } },
      { "name": "limit", "in": "query", "required": false, "schema": { "type": "integer", "minimum": 1, "maximum": 200, "default": 50 } },
      { "name": "offset", "in": "query", "required": false, "schema": { "type": "integer", "minimum": 0, "default": 0 } },
    ],
    "responses": {
      "200": jsonResponse("Fleet usage (carries source + incomplete flags)", {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "window": {
            "type": "object",
            "additionalProperties": false,
            "properties": { "from": { "type": "string", "format": "date" }, "to": { "type": "string", "format": "date" } },
            "required": ["from", "to"],
          },
          "totals": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "apiCalls": { "type": "integer", "minimum": 0 },
              "externalReasoningCalls": { "type": "integer", "minimum": 0 },
              "externalReasoningCostCents": { "type": "integer", "minimum": 0 },
            },
            "required": ["apiCalls", "externalReasoningCalls", "externalReasoningCostCents"],
          },
          "groupBy": { "type": "string", "enum": ["tenant", "plan", "operation", "service"] },
          "data": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "properties": {
                "key": { "type": "string" },
                "apiCalls": { "type": "integer", "minimum": 0 },
                "externalReasoningCalls": { "type": "integer", "minimum": 0 },
                "costCents": { "type": "integer", "minimum": 0 },
              },
              "required": ["key", "apiCalls", "externalReasoningCalls", "costCents"],
            },
          },
          "pagination": paginationBlock,
          "source": { "type": "string", "description": "Where the rollup was read FROM. 'outbox' is prunable, not durable (spec §E1)." },
          "incomplete": { "type": "boolean", "description": "True while the source can lose rows — the honesty flag, not an error." },
        },
        "required": ["window", "totals", "groupBy", "data", "pagination", "source", "incomplete"],
      }),
      "401": problemResponse, "403": problemResponse, "422": problemResponse,
    },
  },
};

adminPaths["/admin/tenants/{id}/api-keys"] = {
  "post": {
    "operationId": "IssueTenantApiKey",
    "summary": "Issue an API key (raw secret shown once)",
    "tags": ["tenant-admin"],
    "security": [{ "bearerAuth": [] }],
    "parameters": [idPathParam],
    "requestBody": {
      "required": false,
      "content": {
        "application/json": {
          "schema": {
            "type": "object",
            "additionalProperties": false,
            "properties": { "label": { "type": "string" }, "expiresAt": { "type": "string", "format": "date-time" } },
          },
        },
      },
    },
    "responses": { "201": { "description": "Key issued (includes raw key once)" }, "401": problemResponse, "403": problemResponse, "404": problemResponse, "422": problemResponse },
  },
  "get": {
    "operationId": "ListTenantApiKeys",
    "summary": "List a tenant's API keys (never returns the secret)",
    "tags": ["tenant-admin"],
    "security": [{ "bearerAuth": [] }],
    "parameters": [
      idPathParam,
      { "name": "limit", "in": "query", "required": false, "schema": { "type": "integer", "minimum": 1, "maximum": 200, "default": 50 } },
      { "name": "offset", "in": "query", "required": false, "schema": { "type": "integer", "minimum": 0, "default": 0 } },
    ],
    "responses": { "200": pagedResponse("Paginated API keys (never the secret)", apiKeyBlock), "401": problemResponse, "403": problemResponse, "404": problemResponse },
  },
};

adminPaths["/admin/tenants/{id}/api-keys/{keyId}/rotate"] = {
  "post": {
    "operationId": "RotateTenantApiKey",
    "summary": "Rotate an API key (issues a new one, revokes the old after grace)",
    "tags": ["tenant-admin"],
    "security": [{ "bearerAuth": [] }],
    "parameters": [idPathParam, keyIdPathParam],
    "requestBody": {
      "required": false,
      "content": {
        "application/json": {
          "schema": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "gracePeriodMinutes": { "type": "integer", "minimum": 0, "maximum": 1440, "default": 0 },
              "label": { "type": "string" },
              "expiresAt": { "type": "string", "format": "date-time" },
            },
          },
        },
      },
    },
    "responses": { "201": { "description": "New key issued (raw shown once)" }, "401": problemResponse, "403": problemResponse, "404": problemResponse, "409": problemResponse, "422": problemResponse },
  },
};

adminPaths["/admin/tenants/{id}/api-keys/{keyId}/revoke"] = {
  "post": {
    "operationId": "RevokeTenantApiKey",
    "summary": "Revoke an API key (idempotent)",
    "tags": ["tenant-admin"],
    "security": [{ "bearerAuth": [] }],
    "parameters": [idPathParam, keyIdPathParam],
    "responses": { "200": { "description": "Key revoked" }, "401": problemResponse, "403": problemResponse, "404": problemResponse },
  },
};

adminPaths["/admin/tenants/{id}/memberships"] = {
  "get": {
    "operationId": "ListTenantMemberships",
    "summary": "List tenant memberships",
    "tags": ["tenant-admin"],
    "security": [{ "bearerAuth": [] }],
    "parameters": [
      idPathParam,
      { "name": "limit", "in": "query", "required": false, "schema": { "type": "integer", "minimum": 1, "maximum": 200, "default": 50 } },
      { "name": "offset", "in": "query", "required": false, "schema": { "type": "integer", "minimum": 0, "default": 0 } },
    ],
    "responses": { "200": pagedResponse("Paginated memberships", membershipBlock), "401": problemResponse, "403": problemResponse, "404": problemResponse },
  },
  "post": {
    "operationId": "AddTenantMembership",
    "summary": "Add a membership (federated user → role)",
    "tags": ["tenant-admin"],
    "security": [{ "bearerAuth": [] }],
    "parameters": [idPathParam],
    "requestBody": {
      "required": true,
      "content": {
        "application/json": {
          "schema": {
            "type": "object",
            "additionalProperties": false,
            "properties": { "userId": { "type": "string" }, "role": roleEnum },
            "required": ["userId", "role"],
          },
        },
      },
    },
    "responses": { "201": { "description": "Membership added" }, "401": problemResponse, "403": problemResponse, "404": problemResponse, "409": problemResponse, "422": problemResponse },
  },
};

adminPaths["/admin/tenants/{id}/memberships/{membershipId}"] = {
  "patch": {
    "operationId": "ChangeTenantMembershipRole",
    "summary": "Change a membership role (keeps >= 1 admin)",
    "tags": ["tenant-admin"],
    "security": [{ "bearerAuth": [] }],
    "parameters": [idPathParam, membershipIdPathParam],
    "requestBody": {
      "required": true,
      "content": {
        "application/json": {
          "schema": { "type": "object", "additionalProperties": false, "properties": { "role": roleEnum }, "required": ["role"] },
        },
      },
    },
    "responses": { "200": { "description": "Membership updated" }, "401": problemResponse, "403": problemResponse, "404": problemResponse, "409": problemResponse, "422": problemResponse },
  },
  "delete": {
    "operationId": "RemoveTenantMembership",
    "summary": "Remove a membership (keeps >= 1 admin)",
    "tags": ["tenant-admin"],
    "security": [{ "bearerAuth": [] }],
    "parameters": [idPathParam, membershipIdPathParam],
    "responses": { "200": { "description": "Membership removed" }, "401": problemResponse, "403": problemResponse, "404": problemResponse, "409": problemResponse },
  },
};
