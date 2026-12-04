# Blank local gate records

Copy these templates to ignored results before filling them. Keep filled receipts local. Review the records before the cut-off in the [run plan](README.md).

## Upload authorization

One authorization may cover multiple deliveries if it names each exact artifact and all included source units. Check approval scope before uploading each new relay frame. The approver must cover the account, settings and destination. Keep proof of authorized processing and delivery with the local record.

| Field                                              | Value |
| -------------------------------------------------- | ----- |
| Run and attempt IDs                                |       |
| Authorized actor or account reference              |       |
| Account tier and destination                       |       |
| Temporary chat, visible model and reasoning effort |       |
| Personalization, web and research settings         |       |
| Attachment or relay-frame delivery route           |       |
| Authorizer and authorization receipt               |       |
| Scope, conditions and expiry of authorization      |       |

| Attempt | Attachment or relay frame | Bytes | SHA-256 | Authorization receipt or scope reference |
| ------- | ------------------------- | ----- | ------- | ---------------------------------------- |
|         |                           |       |         |                                          |

### Operator-selected source units

Use one row for each operator-selected source unit included in an attachment or relay delivery. Enter its actual access basis and the evidence that authorizes the intended upload. Public availability and the designation operator-selected do not by themselves establish hosted-processing permission.

| Source unit ID | Source unit SHA-256 | Actual access basis | Limitations | Processing and delivery authorization receipt |
| -------------- | ------------------- | ------------------- | ----------- | --------------------------------------------- |
|                |                     |                     |             |                                               |

## Adjudication receipt

Use the schema version in the `kind` field. The following structure is blank and cannot clear a gate. Fill one entry for each applicable target and control in the frozen paper-01 target plan. Record at least two distinct annotator identities for each entry, with each position and the actual material inspected, including limits. Retain any disagreement and its disposition. Use an empty `disputes` list only when there were no disputes.

```json
{
  "kind": "citation-review-adjudication@1",
  "familyId": "",
  "targetPlanSha256": "",
  "entries": [
    {
      "slotId": "",
      "ruling": "",
      "annotations": [
        {
          "annotatorId": "",
          "position": "",
          "inspected": [{ "artifact": "", "scope": "", "limitations": [] }]
        }
      ],
      "disputes": [{ "issue": "", "disposition": "" }]
    }
  ]
}
```
