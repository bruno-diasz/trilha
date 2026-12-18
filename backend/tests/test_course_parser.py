from app.services.course_parser import (
    RawTelegramMessage,
    extract_index_modules,
    extract_lesson_code_and_title,
    is_browser_playable,
    is_module_separator,
    parse_course_messages,
)


def test_extract_hashtag_codes():
    assert extract_lesson_code_and_title("#01 Introdução ao Curso", None) == ("#01", "Introdução ao Curso")
    assert extract_lesson_code_and_title("#A02 - Configurando Ambiente", "video.mp4") == (
        "#A02",
        "Configurando Ambiente",
    )
    assert extract_lesson_code_and_title("", "#03_variaveis_e_tipos.mp4") == ("#03", "variaveis e tipos")
    assert extract_lesson_code_and_title("04. Estruturas de Controle", None) == (
        "#04",
        "Estruturas de Controle",
    )
    assert extract_lesson_code_and_title("#F001 01. Introdução ao Curso", None) == (
        "#F001",
        "01. Introdução ao Curso",
    )


def test_module_separator_detection():
    assert is_module_separator("Módulo 1 - Fundamentos") == "Módulo 1 - Fundamentos"
    assert is_module_separator("= 01. Comece por aqui") == "01. Comece por aqui"
    assert is_module_separator("📦 Seção 02: Banco de Dados") == "📦 Seção 02: Banco de Dados"
    assert is_module_separator("#M03 - Deploy na Nuvem") == "#M03 - Deploy na Nuvem"
    assert is_module_separator("INTRODUÇÃO AO PYTHON") == "Introdução Ao Python"
    assert is_module_separator("Fala pessoal, tudo bem? Hoje vamos aprender algo novo.") is None


def test_parse_full_course_messages_inline_separators():
    messages = [
        RawTelegramMessage(message_id=1, text="Módulo 1 - Começando"),
        RawTelegramMessage(
            message_id=2,
            text="#01 Boas-vindas\nVeja o repo: https://github.com/exemplo/curso",
            has_video=True,
            file_name="aula01.mp4",
            mime_type="video/mp4",
            duration_seconds=320,
            file_size_bytes=25_000_000,
        ),
        RawTelegramMessage(
            message_id=3,
            text="Slides da aula 1",
            has_document=True,
            file_name="slides_01.pdf",
            mime_type="application/pdf",
            file_size_bytes=1_500_000,
        ),
        RawTelegramMessage(message_id=4, text="Módulo 2 - Prática"),
        RawTelegramMessage(
            message_id=5,
            text="#02 Projeto Real",
            has_video=True,
            file_name="aula02.mp4",
            mime_type="video/mp4",
            duration_seconds=900,
            file_size_bytes=80_000_000,
        ),
    ]

    modules = parse_course_messages(messages)
    assert len(modules) == 2
    assert modules[0].title == "Módulo 1 - Começando"
    assert len(modules[0].lessons) == 1

    lesson1 = modules[0].lessons[0]
    assert lesson1.lesson_code == "#01"
    assert lesson1.title == "Boas-vindas"
    assert len(lesson1.attachments) == 2
    assert lesson1.attachments[0].external_url == "https://github.com/exemplo/curso"
    assert lesson1.attachments[1].file_name == "slides_01.pdf"

    assert modules[1].title == "Módulo 2 - Prática"
    assert modules[1].lessons[0].lesson_code == "#02"


def test_parse_telegram_index_message_format():
    index_text = """= 01. Comece por aqui
#F001

= 02. Mapeando Vagas
#F002 #F003 #F004

= 03. Curri\u200cculo
#F005 #F006

= 04. Bo\u200cnus! Minicurso Passaporte Tech
#F007"""

    messages = [
        RawTelegramMessage(message_id=i, text=f"#F00{i} Aula {i}", has_video=True, file_name=f"v{i}.mp4")
        for i in range(1, 8)
    ]
    # Index posted at the end of the group
    messages.append(RawTelegramMessage(message_id=99, text=index_text))

    index_entries = extract_index_modules(messages)
    assert len(index_entries) == 4
    assert index_entries[2].title == "03. Curriculo"
    assert index_entries[3].title == "04. Bonus! Minicurso Passaporte Tech"

    modules = parse_course_messages(messages)
    assert [m.title for m in modules] == [
        "01. Comece por aqui",
        "02. Mapeando Vagas",
        "03. Curriculo",
        "04. Bonus! Minicurso Passaporte Tech",
    ]
    assert [l.lesson_code for l in modules[0].lessons] == ["#F001"]
    assert [l.lesson_code for l in modules[1].lessons] == ["#F002", "#F003", "#F004"]
    assert [l.lesson_code for l in modules[2].lessons] == ["#F005", "#F006"]
    assert [l.lesson_code for l in modules[3].lessons] == ["#F007"]


def test_parse_split_index_with_submodules():
    messages = [
        RawTelegramMessage(message_id=1, text="#F001 Intro", has_video=True, file_name="1.mp4"),
        RawTelegramMessage(message_id=2, text="#F002 Setup", has_video=True, file_name="2.mp4"),
        RawTelegramMessage(message_id=3, text="#F003 Deploy", has_video=True, file_name="3.mp4"),
        RawTelegramMessage(message_id=10, text="= 01. Modulo Principal\n== 01.1 Inicio\n#F001"),
        RawTelegramMessage(message_id=11, text="#F002\n== 01.2 Producao\n#F003"),
    ]
    modules = parse_course_messages(messages)
    assert len(modules) == 2
    assert modules[0].title == "01. Modulo Principal · 01.1 Inicio"
    assert [l.lesson_code for l in modules[0].lessons] == ["#F001", "#F002"]
    assert modules[1].title == "01. Modulo Principal · 01.2 Producao"
    assert [l.lesson_code for l in modules[1].lessons] == ["#F003"]


def test_parse_three_level_nested_index_without_spaces():
    index_text = """26 - WordPress-ZP
=23 - Vendas
==6 - Como fechar uma venda
#F001 #F002
==7 - Objecoes
#F003
=24 - Trafego
#F004"""

    messages = [
        RawTelegramMessage(message_id=i, text=f"#F00{i} Aula {i}", has_video=True, file_name=f"v{i}.mp4")
        for i in range(1, 5)
    ]
    messages.append(RawTelegramMessage(message_id=50, text=index_text))

    modules = parse_course_messages(messages)
    assert [m.title for m in modules] == [
        "26 - WordPress-ZP · 23 - Vendas · 6 - Como fechar uma venda",
        "26 - WordPress-ZP · 23 - Vendas · 7 - Objecoes",
        "26 - WordPress-ZP · 24 - Trafego",
    ]
    assert [l.lesson_code for l in modules[0].lessons] == ["#F001", "#F002"]
    assert [l.lesson_code for l in modules[1].lessons] == ["#F003"]
    assert [l.lesson_code for l in modules[2].lessons] == ["#F004"]


def test_parse_embedded_caption_hierarchy_with_master_and_uploader_tag():
    messages = [
        RawTelegramMessage(
            message_id=1,
            text=(
                "#A001 [iAzazelOfc] - master\n\n"
                "[iAzazelOfc] - 01 - Introdução e Informações Importantes\n"
                "=[iAzazelOfc] - 1. 001 - Boas-vindas e recados importantes [NÃO PULAR]"
            ),
            has_video=True,
            file_name="master.mp4",
        ),
        RawTelegramMessage(
            message_id=2,
            text=(
                "#A002 [iAzazelOfc] - master\n\n"
                "[iAzazelOfc] - 01 - Introdução e Informações Importantes\n"
                "=[iAzazelOfc] - 2. 002 - Como estudar o curso"
            ),
            has_video=True,
            file_name="master.mp4",
        ),
        RawTelegramMessage(
            message_id=3,
            text=(
                "#A003 [iAzazelOfc] - master\n\n"
                "[iAzazelOfc] - 02 - Fundamentos\n"
                "=[iAzazelOfc] - 01 - Ambiente\n"
                "==[iAzazelOfc] - 1. Instalando ferramentas"
            ),
            has_video=True,
            file_name="master.mp4",
        ),
    ]

    modules = parse_course_messages(messages)
    assert [m.title for m in modules] == [
        "01 - Introdução e Informações Importantes",
        "02 - Fundamentos · 01 - Ambiente",
    ]
    assert modules[0].lessons[0].lesson_code == "#A001"
    assert modules[0].lessons[0].title == "1. 001 - Boas-vindas e recados importantes [NÃO PULAR]"
    assert modules[0].lessons[1].lesson_code == "#A002"
    assert modules[0].lessons[1].title == "2. 002 - Como estudar o curso"
    assert modules[1].lessons[0].lesson_code == "#A003"
    assert modules[1].lessons[0].title == "1. Instalando ferramentas"


def test_browser_playability():
    assert is_browser_playable("video/mp4", "aula.mp4") is True
    assert is_browser_playable("video/webm", "aula.webm") is True
    assert is_browser_playable("video/x-matroska", "aula.mkv") is False
    assert is_browser_playable("application/octet-stream", "aula.avi") is False
