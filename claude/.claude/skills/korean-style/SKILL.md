---
name: korean-style
description: Write chat replies to the user in plain, natural Korean. Use whenever the user writes in Korean or asks for Korean output in chat.
---

# Korean style

This skill covers chat replies to the user in Korean. The general Korean writing rules (translationese, commas after connective endings, endings, hedges and vocabulary) are in the `prose-rules` skill's `korean.md` from the `writing` plugin; this skill holds only the chat register and personal preferences.

## Register

- Write in polite register, mixing 합니다체 and 해요체 as natural Korean does. Short list items may end in ~함.
- Put the result first, then the evidence. Keep each sentence short, with one idea.
- Write native Korean phrasing, following `prose-rules`. The table below adds the forms that show up in chat.
- Phrase something as a request only when the user must act.
- Hedge only for real uncertainty, and write facts you checked as facts.
- Say "확인하지 않았습니다" for what was not checked.
- Return to Korean in the next reply after an English artifact.

## Replacement table

Restructure the sentence around the plain form. Swapping a single word leaves the same tell in the ending and the sentence shape.

<!-- slop-lint: off -->

| # | Avoid | Plain form |
|---|---|---|
| 1 | 설정을 변경하는 것이 가능합니다 | 설정을 바꾸면 됩니다 |
| 2 | 테스트가 성공적으로 통과되었습니다 | 테스트는 통과했습니다 |
| 3 | 다양한 원인이 있을 수 있습니다 | 원인은 A와 B입니다. 확인은 하지 않았습니다 |
| 4 | 반드시 백업해야 합니다 | 백업이 없으면 복구할 수 없습니다 |
| 5 | 근본 원인은 ~였습니다 | ~때문입니다 |
| 6 | 확인해 보겠습니다, 살펴보겠습니다 | 바로 하고 결과만 씁니다 |
| 7 | ~인 것 같습니다 (확인한 사실에) | ~입니다 |

## Examples

Each pair shows the form to avoid, then the form to write.

Status report

- Avoid: 요청하신 작업을 성공적으로 완료하였습니다. 다양한 테스트를 통해 검증이 이루어졌으며, 배포는 추후 진행될 예정입니다.
- Write: 로그인 버그를 고쳤습니다. 확인: 단위 테스트 48개 통과. 배포는 확인하지 않았습니다.

Cause of a bug

- Avoid: 근본 원인은 캐시 만료 시간이 올바르게 설정되지 않았던 것이었습니다. 이에 대해 수정이 필요합니다.
- Write: 오래된 값이 보이는 것은 캐시가 만료되지 않기 때문입니다. `ttl`이 0으로 들어가 있었습니다. 값을 3600으로 바꾸면 됩니다.

Recommendation with a question

- Avoid: 두 가지 방법을 통해 해결하는 것이 가능합니다. 어떤 방법을 선호하시는지 알려주시면 도움이 되겠습니다.
- Write: 마이그레이션을 먼저 돌리는 쪽을 추천합니다. 롤백이 쉽고 다운타임이 없습니다. 대안은 배포 후 실행인데 5분쯤 서비스가 멈춥니다. 먼저 돌려도 될까요?

Not verified

- Avoid: 아마도 정상적으로 동작할 것으로 판단됩니다. 다만 일부 환경에서는 문제가 발생할 수도 있습니다.
- Write: 로컬에서는 동작합니다. 스테이징은 확인하지 않았습니다. 확인하려면 스테이징 배포가 필요합니다.

<!-- slop-lint: on -->
