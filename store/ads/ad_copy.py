C = {
'tr': (['Söyle, TalkTray ayıklasın','Sesli nottan görev listesi','Yapay zeka ile sesli not','Konuş, hatırlatıcı kurulsun','Alışveriş listesi sesle'],
       ['Mikrofona dokun, konuş: görev, hatırlatma, etkinlik ve not tek kayıttan çıkar.',
        '“Cuma 14’te dişçi, süt al” de; takvim etkinliği ve alışveriş listesi hazır olsun.',
        'Yazmakla uğraşma. Doğal konuş, kaydetmeden önce her şeyi kontrol et.',
        'Ücretsiz başla: ayda 25 kayıt. Ana ekran widget’ıyla tek dokunuşta kayıt.',
        'Aklındakileri unutma: Bugün ve Gecikenler görünümüyle hiçbir şey kaçmasın.']),
'en': (['Say it once. TalkTray sorts it','Voice notes to tasks','AI voice to-do list','Reminders from your voice','Speak your shopping list'],
       ['Tap, talk, done. AI turns one voice note into tasks, reminders, events and notes.',
        'Say “dentist Friday at 2, buy milk” and get an event and a shopping list in seconds.',
        'Stop typing to-dos. Talk naturally and review everything before it’s saved.',
        'Free to start: 25 recordings a month. Home screen widget for one-tap capture.',
        'Your AI voice inbox for tasks, reminders, calendar events and shopping lists.']),
'de': (['Sag es. TalkTray sortiert.','Sprachnotiz zu Aufgaben','KI-To-do-Liste per Stimme','Erinnerungen per Sprache','Einkaufsliste einfach sagen'],
       ['Tippen, sprechen, fertig: KI macht aus einer Sprachnotiz Aufgaben und Termine.',
        'Sag „Freitag 14 Uhr Zahnarzt, Milch kaufen“ – Termin und Einkaufsliste sind da.',
        'Nie wieder To-dos tippen. Natürlich sprechen und vor dem Speichern prüfen.',
        'Kostenlos starten: 25 Aufnahmen im Monat. Widget für Aufnahmen mit einem Tipp.',
        'Dein KI-Sprachposteingang für Aufgaben, Erinnerungen, Termine und Einkäufe.']),
'es': (['Dilo una vez y TalkTray ordena','Notas de voz a tareas','Lista de tareas con IA','Recordatorios con tu voz','Dicta tu lista de la compra'],
       ['Toca, habla y listo: la IA convierte una nota de voz en tareas y recordatorios.',
        'Di “dentista el viernes a las 14, comprar leche” y tendrás evento y lista al instante.',
        'Deja de escribir tareas. Habla con naturalidad y revisa todo antes de guardar.',
        'Empieza gratis: 25 grabaciones al mes. Widget para grabar con un toque.',
        'Tu bandeja de voz con IA para tareas, recordatorios, eventos y compras.']),
'fr': (['Dites-le, TalkTray trie tout','Notes vocales en tâches','To-do list vocale avec IA','Rappels à la voix','Liste de courses à la voix'],
       ['Touchez, parlez, c’est fait : l’IA transforme une note vocale en tâches et rappels.',
        'Dites « dentiste vendredi 14 h, acheter du lait » : événement et liste prêts.',
        'Fini de taper vos tâches. Parlez naturellement et vérifiez avant d’enregistrer.',
        'Gratuit pour commencer : 25 enregistrements par mois. Widget en un geste.',
        'Votre boîte vocale IA pour tâches, rappels, événements et listes de courses.']),
'it': (['Dillo e TalkTray lo ordina','Note vocali in attività','Lista to-do vocale con IA','Promemoria con la voce','Detta la lista della spesa'],
       ['Tocca, parla, fatto: l’IA trasforma una nota vocale in attività e promemoria.',
        'Di’ “dentista venerdì alle 14, comprare latte”: evento e lista spesa pronti.',
        'Basta scrivere to-do. Parla in modo naturale e controlla tutto prima di salvare.',
        'Inizia gratis: 25 registrazioni al mese. Widget per registrare con un tocco.',
        'La tua casella vocale IA per attività, promemoria, eventi e lista della spesa.']),
'ja': (['話すだけでAIが整理','音声メモをタスクに','AI音声ToDoリスト','声でリマインダー設定','買い物リストも声で'],
       ['タップして話すだけ。AIが音声メモをタスク・リマインダー・予定に自動で整理します。',
        '「金曜14時に歯医者、牛乳を買う」と話せば、予定と買い物リストがすぐ完成。',
        'もう入力はいりません。自然に話して、保存する前にまとめて確認できます。',
        '無料で始められます：毎月25回録音。ホーム画面ウィジェットでワンタップ録音。',
        'タスク、リマインダー、予定、買い物をまとめるAI音声インボックス。']),
'ko': (['말하면 AI가 정리해요','음성 메모를 할 일로','AI 음성 할 일 목록','목소리로 알림 설정','장보기 목록도 말로'],
       ['탭하고 말하면 끝. AI가 음성 메모를 할 일, 알림, 일정, 메모로 정리해요.',
        '“금요일 2시 치과, 우유 사기”라고 말하면 일정과 장보기 목록이 바로 생겨요.',
        '이제 할 일을 타이핑하지 마세요. 자연스럽게 말하고 저장 전에 확인하세요.',
        '무료로 시작: 매달 녹음 25회. 홈 화면 위젯으로 한 번에 녹음.',
        '할 일, 알림, 일정, 장보기를 한곳에 모으는 AI 음성 인박스.']),
}
bad=0
for l,(h,d) in C.items():
    for x in h:
        n=len(x) if l not in ('ja','ko') else len(x)*2  # Google: CJK karakter 2 sayılır
        if n>30: print('H',l,n,x); bad+=1
    for x in d:
        n=len(x) if l not in ('ja','ko') else len(x)*2
        if n>90: print('D',l,n,x); bad+=1
print('bad',bad)
