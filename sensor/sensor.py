#!/usr/bin/env python3
"""Sensor "visto atacando" da Panthera IA.

Roda no servidor do honeypot (Cowrie), de hora em hora. Baixa as listas públicas
da Panthera IA (hosts da base e IPs de alertas oficiais), procura esses IPs no log
do Cowrie dos últimos dias e grava um JSON pequeno só com o que bateu. Nada do log
sai daqui além disso: IPs que já são públicos nas listas, datas e contagens.

Uso: sensor.py --logs PASTA_DO_COWRIE --saida ARQUIVO.json [--dias 30] [--site URL]
Só biblioteca padrão do Python 3.
"""
import argparse
import datetime as dt
import glob
import ipaddress
import json
import os
import sys
import tempfile
import urllib.request

SITE = 'https://marianabsctba.github.io/Panthera_IA/'
LISTAS = ['dados/feeds/ips-todos.txt', 'dados/feeds/ips-alertas-oficiais.txt']
EVENTOS_LOGIN = {'cowrie.login.failed', 'cowrie.login.success'}


def baixar_lista(url):
    pedido = urllib.request.Request(url, headers={'User-Agent': 'panthera-ia-sensor'})
    with urllib.request.urlopen(pedido, timeout=30) as r:
        texto = r.read(5_000_000).decode('utf-8', 'replace')
    ips = set()
    for linha in texto.splitlines():
        linha = linha.strip()
        try:
            ip = ipaddress.ip_address(linha)
        except ValueError:
            continue
        if ip.is_global:
            ips.add(str(ip))
    return ips


def arquivos_da_janela(pasta, dias):
    """cowrie.json (o atual) e os girados cowrie.json.AAAA-MM-DD dentro da janela."""
    limite = (dt.date.today() - dt.timedelta(days=dias)).isoformat()
    arquivos = []
    for caminho in glob.glob(os.path.join(pasta, 'cowrie.json*')):
        nome = os.path.basename(caminho)
        if nome == 'cowrie.json' or nome[len('cowrie.json.'):] >= limite:
            arquivos.append(caminho)
    return sorted(arquivos)


def ler_eventos(arquivos, vigiados, limite_iso):
    vistos = {}
    for caminho in arquivos:
        with open(caminho, 'r', encoding='utf-8', errors='replace') as f:
            for linha in f:
                # filtro barato antes de decodificar: a maioria das linhas não interessa
                if '"src_ip"' not in linha:
                    continue
                try:
                    ev = json.loads(linha)
                except ValueError:
                    continue
                ip = ev.get('src_ip')
                if ip not in vigiados:
                    continue
                quando = str(ev.get('timestamp', ''))[:19]
                if quando < limite_iso:
                    continue
                v = vistos.setdefault(ip, {'ip': ip, 'primeiro': quando, 'ultimo': quando, 'sessoes': 0, 'logins': 0, 'comandos': 0, 'protocolos': set()})
                v['primeiro'] = min(v['primeiro'], quando)
                v['ultimo'] = max(v['ultimo'], quando)
                eid = ev.get('eventid', '')
                if eid == 'cowrie.session.connect':
                    v['sessoes'] += 1
                    if ev.get('protocol') in ('ssh', 'telnet'):
                        v['protocolos'].add(ev['protocol'])
                elif eid in EVENTOS_LOGIN:
                    v['logins'] += 1
                elif eid == 'cowrie.command.input':
                    v['comandos'] += 1
    return vistos


def gravar(saida, dados):
    pasta = os.path.dirname(os.path.abspath(saida))
    fd, temporario = tempfile.mkstemp(dir=pasta, prefix='.sensor-')
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        json.dump(dados, f, ensure_ascii=False, separators=(',', ':'))
    os.chmod(temporario, 0o644)
    os.replace(temporario, saida)


def principal():
    p = argparse.ArgumentParser(description='Sensor "visto atacando" da Panthera IA')
    p.add_argument('--logs', required=True, help='pasta com cowrie.json')
    p.add_argument('--saida', required=True, help='arquivo JSON de saída ("-" para a tela)')
    p.add_argument('--dias', type=int, default=30)
    p.add_argument('--site', default=SITE)
    p.add_argument('--testar', action='append', default=[], help='IP extra para conferir se o sensor acha (só com --saida -)')
    a = p.parse_args()
    if a.testar and a.saida != '-':
        sys.exit('--testar só vale com --saida -, para não publicar IP fora das listas')

    vigiados = set(a.testar)
    for lista in LISTAS:
        vigiados |= baixar_lista(a.site + lista)
    if not vigiados:
        sys.exit('nenhum IP para vigiar; o site respondeu vazio')

    agora = dt.datetime.now(dt.timezone.utc)
    limite_iso = (agora - dt.timedelta(days=a.dias)).strftime('%Y-%m-%dT%H:%M:%S')
    vistos = ler_eventos(arquivos_da_janela(a.logs, a.dias), vigiados, limite_iso)

    dados = {
        'versao': 1,
        'gerado': agora.strftime('%Y-%m-%dT%H:%M:%SZ'),
        'janela_dias': a.dias,
        'vigiados': len(vigiados),
        'vistos': [
            {**v, 'protocolos': sorted(v['protocolos']), 'primeiro': v['primeiro'] + 'Z', 'ultimo': v['ultimo'] + 'Z'}
            for v in sorted(vistos.values(), key=lambda x: x['ultimo'], reverse=True)
        ],
    }
    if a.saida == '-':
        json.dump(dados, sys.stdout, ensure_ascii=False, indent=1)
        print()
    else:
        gravar(a.saida, dados)
        print(f"{len(vigiados)} IPs vigiados, {len(dados['vistos'])} vistos atacando nos últimos {a.dias} dias")


if __name__ == '__main__':
    principal()
