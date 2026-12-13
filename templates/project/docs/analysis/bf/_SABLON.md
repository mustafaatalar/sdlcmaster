# BF-{{NNN}} — {{BASLIK}}

Durum: Taslak
Açan: {{ACAN}}
Tasarım onayı: Gerekmiyor
Kullanıcı onayı: Gerekmiyor

## 1. Belirti

Kullanıcı ne gördü? Hata mesajı, yanlış sonuç veya beklenmeyen davranışı sade bir dille yazın.

## 2. Nasıl tekrarlanır

Hatayı tekrar oluşturmak için adım adım ne yapılmalı?

## 3. Beklenen davranış ve kaynağı

Sistem ne yapmalıydı? Dayanağı nedir (BRD/CR/baseline numarası veya kullanıcının ifadesi)?

## 4. Kök neden

Hatanın asıl nedeni nedir? Hangi kodda, hangi koşulda ortaya çıkıyor?

## 5. Çözüm

Hata nasıl giderilecek? Değişecek kodu ve yaklaşımı kısaca yazın.

## 6. Ekrana ve kullanım sürecine etkisi

Düzeltme ekranda veya kullanım sürecinde bir şey değiştiriyor mu? Değiştiriyorsa ne değişiyor? (Kullanıcı onayı satırı bu bölüme göre seçilir: değişiklik varsa Gerekiyor, yoksa Gerekmiyor.)

## 7. Etki analizi

Etkilenen modüller, veri ve riskler. İlişkili önceki CR veya BF varsa belirtin.

## 8. Kabul kriterleri

Her kriterin kimliği olmalı ve otomatik test edilebilir olmalı. En az bir kriter, hatanın tekrarlanma adımlarının artık beklenen sonucu verdiğini söyler. Örnek biçim:

- AC-NNN-01: Given (başlangıç durumu), When (kullanıcının yaptığı), Then (beklenen sonuç).

## 9. Durum bloğu

Taslak / Geliştirmede / Önizlemede / Canlıda (dev). Onay gerekmeyen düzeltme 'bf-start' ile, onay gereken 'approve' ile başlar.
Güncel durum yukarıdaki "Durum:" satırında tutulur.
