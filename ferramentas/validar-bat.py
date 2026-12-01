import io,sys,re
def validar(caminho):
    s=io.open(caminho,encoding='utf-8',errors='replace').read()
    linhas=s.split('\n')
    problemas=[]
    labels=set(); gotos=[]
    for i,l in enumerate(linhas,1):
        esq=l.strip()
        if esq.startswith(':'):
            nome=esq[1:].split()[0] if len(esq)>1 else ''
            if nome and not nome.startswith(':'): labels.add(nome.lower())
        m=re.match(r'^\s*(goto|call)\s+:?([A-Za-z0-9_]+)',esq,re.I)
        if m and m.group(2).lower()!='eof': gotos.append((m.group(2).lower(),i))
        # aspas desbalanceadas fora de rem/echo
        if not esq.lower().startswith('rem') and not re.match(r'^echo\b',esq,re.I):
            if l.count('"')%2: problemas.append(f'linha {i}: aspas impares -> {esq[:70]}')
    for alvo,ln in gotos:
        if alvo not in labels: problemas.append(f'linha {ln}: goto/call para label inexistente :{alvo}')
    return problemas, len(labels)

for f in sys.argv[1:]:
    p,n=validar(f)
    print(f'{f}: {n} labels, {len(p)} problema(s)')
    for x in p[:10]: print('   ',x)
