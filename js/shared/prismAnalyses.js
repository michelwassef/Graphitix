(function installPrismAnalyses(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};

  function cloneJson(value){
    if(value == null) return value;
    return JSON.parse(JSON.stringify(value));
  }

  function nativeId(value){
    if(typeof value === 'string' || typeof value === 'number') return String(value);
    if(value && typeof value === 'object'){
      const id = value.uid ?? value.id ?? value.dataSetId ?? value.datasetId
        ?? value.datasetUid ?? value.uuid;
      return id == null || id === '' ? '' : String(id);
    }
    return '';
  }

  // The original parameter JSON is already retained. Count leaves for the
  // inventory without creating and persisting another copy of every value.
  function countParameterFields(value, depth = 0){
    if(value === undefined || depth > 32) return 0;
    if(value === null || typeof value !== 'object') return 1;
    const children = Array.isArray(value) ? value : Object.values(value);
    return children.length
      ? children.reduce((total, child) => total + countParameterFields(child, depth + 1), 0)
      : 1;
  }

  // A runtime bridge is not an execution certificate. Reopening a .graph file
  // must re-check native parameters and source identities instead of trusting
  // persisted `status`, `engine`, or `settings.exactRecompute` values. The only
  // analysis currently configured automatically by its owning component is
  // the bounded, untied two-group Mann–Whitney path in Box.
  function isValidatedMannWhitneyDefinition({ sheet, parameters, sourceTable, datasetIds, sourceSheetIds } = {}){
    const ids = Array.isArray(datasetIds) ? datasetIds.map(nativeId) : [];
    const sheets = Array.isArray(sourceSheetIds) ? sourceSheetIds.map(nativeId) : [];
    const tableIds = Array.isArray(sourceTable?.datasetIds)
      ? sourceTable.datasetIds.map(nativeId) : [];
    const declaredIds = Array.isArray(sheet?.inputDataSets)
      ? sheet.inputDataSets.map(nativeId) : [];
    const declaredSheets = Array.isArray(sheet?.inputSheets)
      ? sheet.inputSheets.map(nativeId) : [];
    const content = parameters?.content || {};
    const options = content.options || {};
    const output = content.output || {};
    const pValueStyle = output.pValueStyle || {};
    const noEnabledSettings = value => value && typeof value === 'object'
      && !Array.isArray(value) && Object.values(value).every(option => option === false);
    const allowedRootFields = new Set([
      'experimentalDesign', 'options', 'calc', 'residuals', 'report', 'graph', 'output'
    ]);
    if(sheet?.analysisClass !== 'T_TESTS_AND_NONPARAMETRIC'
      || parameters?.$id !== 'analyses/two_sample_tests/parameters.schema.json'
      || content.experimentalDesign !== 'MANN_WHITNEY_TEST'
      || sheet.isAllDataAnalyzed !== true
      || sourceTable?.format !== 'column' || (sourceTable.dataFormat && sourceTable.dataFormat !== 'y_single')
      || sheets.length !== 1
      || nativeId(sourceTable?.sheetId) !== sheets[0]
      || ids.length !== 2 || ids.some(id => !id || !tableIds.includes(id))
      || tableIds.some(id => !id)
      || declaredIds.length !== ids.length
      || declaredIds.some((id, index) => id !== ids[index])
      || declaredSheets.length !== 1 || declaredSheets[0] !== sheets[0]
      || new Set(ids).size !== ids.length
      || tableIds.length < 2 || new Set(tableIds).size !== tableIds.length
      || Object.keys(content).some(key => !allowedRootFields.has(key))
      // Prism output precision affects presentation only. Retain the complete
      // original object, but accept only the observed non-computational profile.
      || (content.output != null && (typeof content.output !== 'object' || Array.isArray(content.output)))
      || Object.keys(output).some(key => !['significantDigitCount', 'pValueStyle'].includes(key))
      || (output.significantDigitCount !== undefined
        && (!Number.isInteger(output.significantDigitCount) || output.significantDigitCount < 1
          || output.significantDigitCount > 15))
      || (output.pValueStyle !== undefined
        && (!pValueStyle || typeof pValueStyle !== 'object' || Array.isArray(pValueStyle)
          || Object.keys(pValueStyle).some(key => !['type', 'decimalDigitCount'].includes(key))
          || !['UNKNOWN', 'FIXED', 'SCIENTIFIC'].includes(pValueStyle.type)
          || (pValueStyle.decimalDigitCount !== undefined
            && (!Number.isInteger(pValueStyle.decimalDigitCount) || pValueStyle.decimalDigitCount < 0))))
      || (content.residuals && Object.keys(content.residuals).some(key =>
        !['diagnostics', 'graphs'].includes(key)))
      || options.pValueTailType !== 'P_VALUE_TWO_TAILED'
      || (options.significanceLevel ?? 0.05) !== 0.05
      || (options.swapDirection !== undefined && options.swapDirection !== false)
      || Object.keys(options).some(key => !['swapDirection','pValueTailType','significanceLevel'].includes(key))
      || ![content.calc, content.residuals?.diagnostics,
        content.residuals?.graphs, content.report, content.graph]
        .every(value => value == null || noEnabledSettings(value))){
      return false;
    }
    return true;
  }

  // Two-sample recipes use native dataset UUIDs as their contrast identity. Prism's swapDirection reverses the signed comparison
  // (observed in the native sample1/sample2 identities). The Box renderer may
  // reorder physical columns, so this ordering must be applied at the *source
  // binding boundary*, never inferred from selected UI column order.
  // A single schema and source-binding contract for Prism two-group designs.
  // The numerical engine stays in Box; these are only validated owner controls.
  const TWO_SAMPLE_DESIGNS = Object.freeze({
    UNPAIRED_T_TEST: { statsTest:'parametric', statsPaired:false, statsPairwiseParametricVariant:'classic' },
    WELCH_T_TEST: { statsTest:'parametric', statsPaired:false, statsPairwiseParametricVariant:'welch' },
    PAIRED_T_TEST: { statsTest:'parametric', statsPaired:true, statsPairwiseParametricVariant:'classic' },
    RATIO_PAIRED_T_TEST: { statsTest:'parametric', statsPaired:true, statsPairwiseParametricVariant:'ratioT' },
    MANN_WHITNEY_TEST: { statsTest:'nonparametric', statsPaired:false, statsNonParametricVariant:'mannWhitney', statsResamplingMode:'exact' },
    WILCOXON_TEST: { statsTest:'nonparametric', statsPaired:true, statsNonParametricVariant:'wilcoxonSignedRank', statsResamplingMode:'exact' },
    KOLMOGOROV_SMIRNOV_TEST: { statsTest:'nonparametric', statsPaired:false, statsNonParametricVariant:'kolmogorovSmirnov', statsResamplingMode:'exact' }
  });

  // The native analysis parameters are independent of how arithmetic means
  // are stored. Only sufficient-statistics-compatible designs may use the
  // entered-mean source formats; all raw-only recipes keep their old domain.
  function isEnteredMeanSource(table){
    return ['y_sd_n', 'y_se_n'].includes(table?.dataFormat);
  }
  function isColumnAnalysisSource(table){
    return table?.format === 'column' || (table?.format === 'grouped'
      && table.summaryLayout === 'column' && isEnteredMeanSource(table));
  }
  function deriveTwoSampleRecipe({ sheet, parameters, sourceTable, datasetIds, sourceSheetIds } = {}){
    const design = parameters?.content?.experimentalDesign;
    if(!Object.prototype.hasOwnProperty.call(TWO_SAMPLE_DESIGNS, design)) return null;
    const content = parameters.content;
    const options = content.options || {};
    const output = content.output || {};
    const onlyKeys = (value, keys) => value && typeof value === 'object'
      && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key));
    const allDisabled = value => value == null || (onlyKeys(value, Object.keys(value))
      && Object.values(value).every(flag => flag === false));
    const ids = Array.isArray(datasetIds) ? datasetIds.map(nativeId) : [];
    const declared = (sheet?.inputDataSets || []).map(nativeId);
    const nativeSheets = (sheet?.inputSheets || []).map(nativeId);
    const sourceSheets = Array.isArray(sourceSheetIds) ? sourceSheetIds.map(nativeId) : [];
    const tableIds = (sourceTable?.datasetIds || []).map(nativeId);
    // Prism can save a two-sample analysis of selected columns in a wider table.
    // The declared dataset IDs below determine which observations enter the test.
    const hasSelectedSubset = sheet?.isAllDataAnalyzed === false && ids.length < tableIds.length;
    const graph = content.graph;
    // The estimation plot is an optional graph output. Its confidence-interval
    // display switch does not change how the numerical test is calculated.
    const graphOptionsSupported = allDisabled(graph) || (
      onlyKeys(graph, ['differences', 'correlation', 'ranks', 'confidenceInterval'])
      && graph.confidenceInterval === true
      && Object.entries(graph).every(([key, flag]) => key === 'confidenceInterval' || flag === false)
    );
    if(sheet?.analysisClass !== 'T_TESTS_AND_NONPARAMETRIC'
      || parameters?.$id !== 'analyses/two_sample_tests/parameters.schema.json'
      || (sheet.isAllDataAnalyzed !== true && !hasSelectedSubset)
      || !isColumnAnalysisSource(sourceTable)
      || sourceSheets.length !== 1 || sourceSheets[0] !== nativeId(sourceTable.sheetId)
      || nativeSheets.length !== 1 || nativeSheets[0] !== sourceSheets[0]
      || ids.length !== 2 || new Set(ids).size !== 2
      || declared.length !== 2 || declared.some((id, index) => id !== ids[index])
      || ids.some(id => !tableIds.includes(id))
      || !onlyKeys(content, ['experimentalDesign','options','calc','residuals','report','graph','output'])
      || !onlyKeys(options, ['swapDirection','pValueTailType','significanceLevel'])
      || typeof options.swapDirection !== 'boolean'
      // The atlas certifies reversed one-sided Student/Welch/paired and
      // Wilcoxon tests. Ratio and KS are currently certified two-sided only.
      || !(['P_VALUE_TWO_TAILED','P_VALUE_ONE_TAILED'].includes(options.pValueTailType))
      || (options.pValueTailType === 'P_VALUE_ONE_TAILED'
        && (options.swapDirection !== true || ![
          'UNPAIRED_T_TEST','WELCH_T_TEST','PAIRED_T_TEST','WILCOXON_TEST','MANN_WHITNEY_TEST'
        ].includes(design)))
      || options.significanceLevel !== 0.05
      || !onlyKeys(content.calc || {}, ['modelComparisonAIC','ciOfDifferenceBetweenMedians',
        'ciOfMedianOfDifferences','usePrattMethod']) || !allDisabled(content.calc)
      || !onlyKeys(content.residuals || {}, ['diagnostics','graphs'])
      || !allDisabled(content.residuals?.diagnostics)
      || !allDisabled(content.residuals?.graphs)
      || !allDisabled(content.report)
      || !graphOptionsSupported
      || !onlyKeys(output, ['significantDigitCount','pValueStyle'])
      || (output.significantDigitCount !== undefined
        && (!Number.isInteger(output.significantDigitCount)
          || output.significantDigitCount < 1 || output.significantDigitCount > 15))
      || (output.pValueStyle !== undefined
        && (!onlyKeys(output.pValueStyle, ['type','decimalDigitCount'])
          || !['UNKNOWN','FIXED','SCIENTIFIC','P_VALUE_STYLE_GP'].includes(output.pValueStyle.type)
          || (output.pValueStyle.decimalDigitCount !== undefined
            && (!Number.isInteger(output.pValueStyle.decimalDigitCount)
              || output.pValueStyle.decimalDigitCount < 0))))) return null;
    return {
      ...TWO_SAMPLE_DESIGNS[design], statsMode:'all',
      statsRunOmnibus:false, statsRunPairwise:true, statsTrendTest:false,
      statsAlternative:options.pValueTailType === 'P_VALUE_ONE_TAILED' ? 'greater' : 'two-sided',
      // Prism's tested one-sided profiles still display a two-sided 95% CI.
      statsCiAlternative: options.pValueTailType === 'P_VALUE_ONE_TAILED' ? 'two-sided' : null,
      statsOutlierMode:'none', statsCorrection:'none', statsCorrectionExplicit:true,
      statsPostHoc:'standard', statsCiLevel:0.95, statsAdvancedOpen:true
    };
  }

  // Source identity is rebound afresh after import, edits, and .graph reopen.
  // No persisted physical column indexes or cached Prism results are trusted.
  function orderedNativeTwoSampleColumns(definition){
    if(definition?.engine !== 'box' || definition?.status !== 'supported'
      || !Object.prototype.hasOwnProperty.call(TWO_SAMPLE_DESIGNS,
        definition?.nativeDescriptor?.parameters?.content?.experimentalDesign)) return null;
    const ids = definition.datasetIds || [];
    const columns = definition.sourceColumnIndexes || [];
    if(ids.length !== 2 || columns.length !== 2
      || columns[0] === columns[1]
      || columns.some(index => !Number.isInteger(index) || index < 0)) return null;
    return definition.nativeDescriptor.parameters.content.options.swapDirection
      ? [columns[1], columns[0]] : columns.slice();
  }

  function includedRawMatrix(matrix, exclusions){
    const normalized = Array.isArray(exclusions) ? {cells:exclusions} : exclusions;
    const hasExclusions = !!(normalized?.rows?.length || normalized?.cols?.length || normalized?.cells?.length);
    return hasExclusions ? Shared.hot?.applyExclusionsToMatrix?.(matrix,normalized) : matrix;
  }

  function validateFactorialSource(definition, matrix, exclusions, summarySnapshot, sourceGeometry){
    const table = definition.nativeDescriptor?.sourceTable;
    if(!Array.isArray(table?.datasetIds) || !Array.isArray(definition.datasetIds)) return false;
    const groups = definition.datasetIds.length;
    if(definition.sourceColumnIndexes?.length !== groups
      || definition.sourceColumnIndexes.some((index,i)=>index!==i)
      || groups !== table.datasetIds.length
      || definition.datasetIds.some((id,i)=>id!==table.datasetIds[i])) return false;
    let data;
    if(summarySnapshot){
      const schema = summarySnapshot.schema;
      if(schema?.layout !== 'grouped' || !Shared.summaryData.supportsIndependentMeanInference('box',schema)
        || table.dataFormat !== (schema.format.uncertainty==='sd'?'y_sd_n':'y_se_n')
        || schema.datasets/schema.conditionsPerGroup !== groups) return false;
      data = Shared.summaryData.groupedMeanInput(summarySnapshot);
    }else{
      const conditions = sourceGeometry?.groupedConditions;
      if(table.dataFormat !== 'y_replicates' || !Number.isSafeInteger(conditions) || conditions < 2) return false;
      const width = groups*conditions;
      if(matrix.length < 3 || matrix[0].length < width || !Array.isArray(matrix[1])
        || matrix.some(row=>!Array.isArray(row) || row.slice(width).some(value=>numericObservation(value)!==null))) return false;
      const groupLabels = Array.from({length:groups},(_,i)=>String(matrix[0][i*conditions]??'').trim());
      const conditionLabels = matrix[1].slice(0,conditions).map(value=>String(value??'').trim());
      if(groupLabels.some(label=>!label) || new Set(groupLabels).size!==groups
        || conditionLabels.length!==conditions || conditionLabels.some(label=>!label)
        || new Set(conditionLabels).size!==conditions
        || groupLabels.some((_,i)=>conditionLabels.some((label,j)=>String(matrix[1][i*conditions+j]??'').trim()!==label))) return false;
      const included = includedRawMatrix(matrix,exclusions);
      if(!included) return false;
      const observations = Shared.boxStatsModel?.collectGroupedObservations(included,{
        groupsCount:groups,conditionsCount:conditions,headerRows:2,parseValue:numericObservation
      });
      if(!observations?.ok || observations.invalidCells) return false;
      data = {...observations,groupLabels,conditionLabels};
    }
    // The same ordinary factorial model certifies residual variance and
    // degrees of freedom in both cases; no observation reconstruction.
    if(definition.settings?.groupedStats?.analysis==='mixedEffectsREMLPostHoc'){
      if(summarySnapshot)return false;
      const engine=Shared.mixedEffectsAnalysis || (typeof require==='function' ? require('./mixedEffectsAnalysis.js') : null);
      return data.ok && engine?.compute(data,{scope:definition.settings.groupedStats.comparisonScope,
        familyMode:definition.settings.groupedStats.multiplicityFamily,correction:definition.settings.statsCorrection,
        ciLevel:definition.settings.statsCiLevel})?.ok===true;
    }
    return data.ok && Shared.boxStatsModel?.fitIndependentFactorial?.(data)?.ok === true;
  }

  function validateImportedBoxInput(definition, matrix, exclusions = null, summarySnapshot = null, sourceGeometry = null){
    if(definition?.engine !== 'box' || definition.status !== 'supported'
      || !Array.isArray(matrix) || !Array.isArray(matrix[0])) return false;
    const design = definition.nativeDescriptor?.parameters?.content?.experimentalDesign;
    if(design === 'MANN_WHITNEY_TEST' && !summarySnapshot) return validateExactBoxInput(definition, matrix, exclusions);
    if(definition.analysisClass==='TWO_WAY_ANOVA') return validateFactorialSource(definition,matrix,exclusions,summarySnapshot,sourceGeometry);
    const multiple=definition.analysisClass==='ONE_WAY_ANOVA';
    const ordered=multiple ? definition.sourceColumnIndexes : orderedNativeTwoSampleColumns(definition);
    if(!Array.isArray(ordered) || ordered.length < (multiple?3:2)
      || ordered.some(index=>!Number.isInteger(index) || index<0 || index>=matrix[0].length)
      || new Set(ordered).size!==ordered.length) return false;
    if(multiple && definition.settings?.statsMode==='reference'
      && !ordered.includes(definition.settings.statsRef)) return false;
    if(summarySnapshot){
      const schema = summarySnapshot.schema;
      const expectedFormat = schema?.format?.uncertainty === 'sd' ? 'y_sd_n' : 'y_se_n';
      if(!Shared.summaryData?.supportsIndependentMeanInference('box', schema) || schema.layout !== 'column'
        || definition.nativeDescriptor?.sourceTable?.dataFormat !== expectedFormat
        || !['UNPAIRED_T_TEST','WELCH_T_TEST','ORDINARY_ANOVA'].includes(design)) return false;
      const reader = Shared.summaryData.createSourceReader(schema);
      const moments = new Map(Array.from(reader.records(matrix, summarySnapshot.isExcluded), item =>
        [item.firstColumn, Shared.summaryData.meanMoments(item.record)]));
      const selected = ordered.map(index => moments.get(index));
      return selected.every(value => value && value.M2 > 0)
        && Number.isSafeInteger(selected.reduce((total,value) => total + value.n, 0));
    }
    // A typed recipe must never be executed against a raw observation matrix.
    if(isEnteredMeanSource(definition.nativeDescriptor?.sourceTable)) return false;
    const included = includedRawMatrix(matrix,exclusions);
    if(!Array.isArray(included)) return false;
    const counts = ordered.map(()=>0);
    let completePairs=0;
    const pooled=[];
    const pairedDifferences=[];
    for(let rowIndex=1;rowIndex<included.length;rowIndex++){
      const values=ordered.map(index=>numericObservation(included[rowIndex]?.[index]));
      if(values.some(value=>Number.isNaN(value))) return false;
      values.forEach((value,group)=>{
        if(value!==null){ counts[group]++; pooled.push(value); }
      });
      if(values.every(value=>value!==null)){
        completePairs++;
        if(definition.settings.statsPaired){
          const subtract=Shared.boxStatsModel?.subtractRankObservation;
          pairedDifferences.push(typeof subtract==='function'
            ? subtract(values[0],values[1]) : values[0]-values[1]);
        }
      }
      // Do not silently change the paired-subject policy.
      if(definition.settings.statsPaired && values.some(value=>value!==null)
        && !values.every(value=>value!==null)) return false;
    }
    if(!counts.every(count=>count>=2)
      || (definition.settings.statsPaired && completePairs<2)) return false;
    if(design==='FRIEDMAN_TEST'){
      // This native profile requests exact omnibus inference and paired Dunn
      // comparisons. Group-subject alignment and no tied within-row ranks are
      // part of the verified numerical contract; never coerce either to an
      // asymptotic approximation when the requested exact distribution is too large.
      if(!definition.settings.statsPaired
        || !Shared.boxStatsModel?.canComputeExactFriedman?.(completePairs,ordered.length)) return false;
      for(let row=1;row<included.length;row++){
        const values=ordered.map(index=>numericObservation(included[row]?.[index]));
        if(values.every(value=>value===null)) continue;
        if(new Set(values).size!==values.length) return false;
      }
    }
    if(design==='RATIO_PAIRED_T_TEST' && pooled.some(value=>value<=0)) return false;
    if(design==='WILCOXON_TEST'){
      const nonZero=pairedDifferences.filter(value=>value!==0);
      return nonZero.length>0
        && Shared.boxStatsModel?.canComputeExactSignedRank?.(nonZero.length)===true;
    }
    if(design==='KOLMOGOROV_SMIRNOV_TEST'){
      // The certified native KS profile uses continuous observations and an
      // exactly enumerable label-allocation null, not an approximation.
      if(new Set(pooled).size!==pooled.length) return false;
      const total=pooled.length;
      const choose=Math.min(...counts);
      let allocations=1;
      for(let i=1;i<=choose;i++){
        allocations=allocations*(total-choose+i)/i;
        if(allocations>50000) return false;
      }
    }
    return true;
  }

  // Executable multi-group recipes share the same input/owner contract as
  // two-sample tests. In particular, the overall test is independent of the
  // comparison scope: Prism can request ANOVA plus Dunnett versus a control.
  // Native result values are NEVER read or persisted by this translator.
  const PRISM_POOLED_CORRECTIONS=Object.freeze({
    BONFERRONI_DUNN:'bonferroni',BONFERRONI_SIDAK:'sidak',
    HOLM_SIDAK:'holm-sidak',BENJAMINI_HOCHBERG:'bh',
    BENJAMINI_YEKUTIELI:'by',NO_CORRECTION:'none'
  });

  function deriveOneWayAnalysisRecipe({sheet,parameters,sourceTable,datasetIds,sourceSheetIds}={}){
    const content=parameters?.content || {};
    const design=content.experimentalDesign;
    const supportedDesigns=new Set(['ORDINARY_ANOVA','KRUSKAL_WALLIS_TEST','FRIEDMAN_TEST',
      'REPEATED_MEASURES_ANOVA','BROWN_FORSYTHE_ANOVA']);
    const ids=Array.isArray(datasetIds)?datasetIds.map(nativeId):[];
    const tableIds=(sourceTable?.datasetIds || []).map(nativeId);
    const declared=(sheet?.inputDataSets || []).map(nativeId);
    const sourceSheets=(sourceSheetIds || []).map(nativeId);
    // Explicit selected native columns retain physical source identities.
    // The independently qualified raw profile is three of four columns.
    const hasSelectedSubset=sheet?.isAllDataAnalyzed===false
      &&sourceTable?.format==='column'&&sourceTable.dataFormat==='y_single'
      &&tableIds.length===4&&new Set(tableIds).size===4&&ids.length===3
      &&ids.every((uid,i)=>tableIds.indexOf(uid)>=0
        &&(!i||tableIds.indexOf(uid)>tableIds.indexOf(ids[i-1]))
        &&sheet.inputDataSets?.[i]?.idx===String.fromCharCode(65+tableIds.indexOf(uid)));
    const onlyKeys=(value,keys)=>value && typeof value==='object'
      && !Array.isArray(value) && Object.keys(value).every(key=>keys.includes(key));
    const allFalse=value=>onlyKeys(value,Object.keys(value))
      && Object.values(value).every(flag=>flag===false);
    const post=content.postTests || {};
    const tests=post.pairwiseTests || {};
    const comparison=tests.pairwiseDesign || {};
    const multiple=tests.multipleComparisons || {};
    const statistical=multiple.statistical || {};
    const output=content.output || {};
    const repeatedMeasures=content.repeatedMeasures || {};
    if(sheet?.analysisClass!=='ONE_WAY_ANOVA'
      || parameters?.$id!=='analyses/one_way_anova/parameters.schema.json'
      || !supportedDesigns.has(design)
      || (sheet.isAllDataAnalyzed!==true&&!hasSelectedSubset)
      || !isColumnAnalysisSource(sourceTable)
      || sourceSheets.length!==1 || sourceSheets[0]!==nativeId(sourceTable.sheetId)
      || (sheet.inputSheets || []).length!==1
      || nativeId(sheet.inputSheets[0])!==sourceSheets[0]
      || ids.length<3 || new Set(ids).size!==ids.length
      || ids.some(id=>!id || !tableIds.includes(id))
      || declared.length!==ids.length || declared.some((id,index)=>id!==ids[index])
      || !onlyKeys(content,['experimentalDesign','options','calc','repeatedMeasures',
        'postTests','residuals','report','graph','output'])
      || !onlyKeys(content.options || {},['includeInteractionTerm'])
      || content.options?.includeInteractionTerm===true
      || !onlyKeys(content.calc || {},['modelComparisonAIC'])
      || content.calc?.modelComparisonAIC!==false
      // Repeated-measures settings are inactive for the supported ordinary
      // one-way/rank designs, but unknown fields must not silently execute.
      || !onlyKeys(repeatedMeasures,['method','assumeSphericity',
        'removeNonPositiveRandomEffects','useInitialValuesFromGLM'])
      || !['GLM','OPTIONAL'].includes(repeatedMeasures.method)
      || repeatedMeasures.assumeSphericity!==false
      || (design==='REPEATED_MEASURES_ANOVA' && repeatedMeasures.method!=='GLM')
      || typeof repeatedMeasures.removeNonPositiveRandomEffects!=='boolean'
      || typeof repeatedMeasures.useInitialValuesFromGLM!=='boolean'
      || !onlyKeys(content.residuals || {},['diagnostics','graphs'])
      || !onlyKeys(content.residuals?.diagnostics || {},['normalityTests','heteroscedasticityTests'])
      || !onlyKeys(content.residuals?.graphs || {},['residualsPlot','homoscedasticityPlot','qqPlot','heatMapPlot'])
      || !allFalse(content.residuals?.graphs || {})
      || content.residuals?.diagnostics?.normalityTests===true
      || !onlyKeys(content.report || {},['descriptiveStatistics','goodnessOfFit'])
      || !allFalse(content.report || {})
      || !onlyKeys(content.graph || {},['ranks']) || !allFalse(content.graph || {})
      || !onlyKeys(output,['significantDigitCount','pValueStyle'])
      || (output.significantDigitCount!==undefined && (!Number.isInteger(output.significantDigitCount)
        || output.significantDigitCount<1 || output.significantDigitCount>15))
      || !onlyKeys(output.pValueStyle || {},['type','decimalDigitCount'])
      || (output.pValueStyle?.type && !['UNKNOWN','FIXED','SCIENTIFIC','P_VALUE_STYLE_GP'].includes(output.pValueStyle.type))
      || (output.pValueStyle?.decimalDigitCount!==undefined &&
        (!Number.isInteger(output.pValueStyle.decimalDigitCount)||output.pValueStyle.decimalDigitCount<0))
      || !onlyKeys(post,['type','pairwiseTests']) || post.type!=='PAIRWISE_TESTS'
      || !onlyKeys(tests,['pairwiseDesign','multipleComparisons','graph','options'])
      || !onlyKeys(comparison,['type','controlID','selectedPairIDList'])
      || !['ALL_VS_ALL','CONTROL_VS_ALL'].includes(comparison.type)
      || !Array.isArray(comparison.selectedPairIDList) || comparison.selectedPairIDList.length
      || !onlyKeys(tests.graph || {},['differences','confidenceIntervals'])
      || !allFalse(tests.graph || {})
      || !onlyKeys(tests.options || {},['swapDirection'])
      || tests.options?.swapDirection!==false
      || !onlyKeys(multiple,['type','statistical','fdr','noCorrection'])
      || !['STATISTICAL','FDR','NO_CORRECTION'].includes(multiple.type)
      || !onlyKeys(multiple.fdr || {},['test','options'])
      || !onlyKeys(multiple.fdr?.options || {},['discoveryLevel'])
      || multiple.fdr?.options?.discoveryLevel!==0.05
      || !onlyKeys(multiple.noCorrection || {},['options'])
      || !onlyKeys(multiple.noCorrection?.options || {},['significanceLevel'])
      || multiple.noCorrection?.options?.significanceLevel!==0.05
      || !onlyKeys(statistical,['test','report','options'])
      || !onlyKeys(statistical.report || {},['adjustedPValues'])
      || statistical.report?.adjustedPValues!==true
      || !onlyKeys(statistical.options || {},['significanceLevel'])
      || statistical.options?.significanceLevel!==0.05) return null;

    const reference=comparison.type==='CONTROL_VS_ALL';
    // Only the active multiple-comparison branch can determine the engine.
    // Inactive Prism branches are retained, never executed as fallbacks.
    const method=multiple.type==='STATISTICAL' ? statistical.test
      : multiple.type==='FDR' ? multiple.fdr?.test : 'NO_CORRECTION';
    const selectedCorrection=Object.prototype.hasOwnProperty.call(PRISM_POOLED_CORRECTIONS,method)
      ? PRISM_POOLED_CORRECTIONS[method] : null;
    // The entered-mean native all-pairs Sidak fixture certifies the same
    // common-MSE kernel and simultaneous family used by ordinary Box stats.
    // The independently qualified raw all-pairs BH and uncorrected
    // profiles use the same common-MSE engine; entered-mean admission
    // retains its separate numerical qualification boundary.
    const pooled=(design==='ORDINARY_ANOVA' && selectedCorrection!==null
      && ((reference && ((multiple.type==='STATISTICAL' && ['BONFERRONI_DUNN',
        'BONFERRONI_SIDAK','HOLM_SIDAK'].includes(method))
        || (multiple.type==='FDR' && ['BENJAMINI_HOCHBERG',
          'BENJAMINI_YEKUTIELI'].includes(method))
        || (multiple.type==='NO_CORRECTION' && method==='NO_CORRECTION')))
        || (!reference && ((multiple.type==='STATISTICAL' && method==='BONFERRONI_SIDAK')
          || (sourceTable.dataFormat==='y_single' && ((multiple.type==='FDR' && ['BENJAMINI_HOCHBERG','BENJAMINI_YEKUTIELI'].includes(method))
            || (multiple.type==='STATISTICAL' && ['BONFERRONI_DUNN','HOLM_SIDAK'].includes(method))
            || (multiple.type==='NO_CORRECTION' && method==='NO_CORRECTION')))))));
    const supported=pooled || (multiple.type==='STATISTICAL' && (
      (design==='ORDINARY_ANOVA' && ((!reference && method==='TUKEY')
        || (reference && method==='DUNNET')))
      || (design==='KRUSKAL_WALLIS_TEST' && !reference && method==='DUNN')
      || (design==='FRIEDMAN_TEST' && method==='DUNN')
      || (design==='REPEATED_MEASURES_ANOVA' && reference && method==='DUNNET')
      || (design==='BROWN_FORSYTHE_ANOVA' && reference && method==='DUNNET_T3')));
    if(!supported) return null;
    if(hasSelectedSubset&&(multiple.type!=='STATISTICAL'||!(
      (design==='ORDINARY_ANOVA'&&method===(reference?'DUNNET':'TUKEY'))
      ||(design==='FRIEDMAN_TEST'&&method==='DUNN')
      ||(design==='REPEATED_MEASURES_ANOVA'&&reference&&method==='DUNNET')
      ||(design==='BROWN_FORSYTHE_ANOVA'&&reference&&method==='DUNNET_T3')))) return null;
    const refId=reference?nativeId(comparison.controlID?.col):null;
    if(reference && (!refId || !ids.includes(refId))) return null;
    if(reference&&hasSelectedSubset&&(comparison.controlID.col.idx!==tableIds.indexOf(refId)
      ||comparison.controlID.col.title!==sheet.inputDataSets[ids.indexOf(refId)].title)) return null;
    const friedman=design==='FRIEDMAN_TEST';
    const repeated=design==='REPEATED_MEASURES_ANOVA';
    const brown=design==='BROWN_FORSYTHE_ANOVA';
    return {
      statsTest:design==='ORDINARY_ANOVA'||repeated||brown?'parametric':'nonparametric',
      statsPaired:friedman||repeated, statsMode:reference?'reference':'all',
      statsRunOmnibus:true, statsRunPairwise:true, statsTrendTest:false, statsCiAlternative:null,
      statsOmnibusParametricVariant:brown?'brownForsythe':'classic',
      statsPairwiseParametricVariant:'classic',
      ...(repeated?{statsSphericityCorrection:'greenhouse-geisser'}:{}),
      // The reference-scope pairwise plan is paired Wilcoxon; the separately
      // enabled omnibus plan resolves to Friedman, while the explicitly
      // selected Dunn post-hoc uses the shared within-subject rank model.
      statsNonParametricVariant:friedman?(reference?'wilcoxonSignedRank':'friedman'):'kruskalWallis',
      statsPostHoc:friedman?'friedmanDunn':repeated?'pairedDunnett'
        :brown?'dunnettT3Reference':pooled?'anovaPooled'
        :method==='TUKEY'?'tukey':method==='DUNNET'?'dunnettTest':'dunn',
      statsCorrection:pooled?selectedCorrection:method==='DUNN'?'bonferroni':'none',
      statsCorrectionExplicit:true, statsOutlierMode:'none',
      statsAlternative:'two-sided', statsCiLevel:0.95, statsAdvancedOpen:true,
      ...(friedman?{statsResamplingMode:'exact'}:{}),
      ...(reference ? {referenceDatasetUid:refId}: {})
    };
  }

  // One measured DESCRIPTIVE_STATISTICS profile maps to the existing Box
  // summary and one-sample t engines. Median intervals, geometric/harmonic
  // means and the other native options stay unsupported until their exact
  // Graphitix engines exist. The full native parameters remain in the owner
  // descriptor; this is only the executable subset.
  function deriveDescriptiveStatisticsRecipe({ sheet, parameters, sourceTable, datasetIds, sourceSheetIds } = {}){
    const content = parameters?.content || {};
    const data = content.data || {};
    const calc = content.calc || {};
    const options = content.options || {};
    const output = content.output || {};
    const pValueStyle = output.pValueStyle || {};
    const supportedFields = new Set([
      'sum', 'mean', 'meanCI', 'coefficientOfVariation', 'skewnessAndKurtosis',
      'minMaxRange', 'median', 'medianCI', 'percentiles', 'geometricMean',
      'geometricMeanCI', 'harmonicMean', 'harmonicMeanCI', 'quadraticMean',
      'quadraticMeanCI'
    ]);
    const ids = Array.isArray(datasetIds) ? datasetIds.map(nativeId) : [];
    const sourceIds = Array.isArray(sourceTable?.datasetIds) ? sourceTable.datasetIds.map(nativeId) : [];
    const sheetIds = Array.isArray(sourceSheetIds) ? sourceSheetIds.map(nativeId) : [];
    const sourceIndexes = ids.map(id => sourceIds.indexOf(id));
    const only = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
      && Object.keys(value).every(key => keys.includes(key));
    const exactCalc = Object.keys(calc).length > 0 && only(calc, [...supportedFields])
      && Object.values(calc).every(value => typeof value === 'boolean')
      && calc.sum === true && calc.mean === true && calc.meanCI === true
      && calc.minMaxRange === true && typeof calc.median === 'boolean'
      && [...supportedFields].filter(key => !['sum', 'mean', 'meanCI', 'minMaxRange', 'median'].includes(key))
        .every(key => calc[key] === false);
    if(sheet?.analysisClass !== 'DESCRIPTIVE_STATISTICS'
      || sheet.isAllDataAnalyzed !== true
      || parameters?.$id !== 'analyses/descriptive_statistics/parameters.schema.json'
      || sourceTable?.format !== 'column' || sourceTable?.dataFormat !== 'y_single'
      || ids.length < 1 || ids.some(id => !id) || new Set(ids).size !== ids.length
      || sourceIds.some(id => !id) || new Set(sourceIds).size !== sourceIds.length
      || sourceIndexes.some(index => index < 0) || new Set(sheetIds).size !== 1
      || sheetIds[0] !== nativeId(sourceTable?.sheetId)
      || !only(content, ['data', 'calc', 'options', 'output'])
      || !only(data, ['handleReplicatesAs']) || data.handleReplicatesAs !== 'AVERAGE'
      || !exactCalc
      || !only(options, ['confidenceLevel', 'percentileLevel'])
      || options.confidenceLevel !== 95
      || options.percentileLevel !== undefined && options.percentileLevel !== 90
      || !only(output, ['significantDigitCount', 'pValueStyle'])
      || output.significantDigitCount !== undefined
        && (!Number.isInteger(output.significantDigitCount) || output.significantDigitCount < 1
          || output.significantDigitCount > 15)
      || output.pValueStyle !== undefined
        && (!only(pValueStyle, ['type', 'decimalDigitCount'])
          || pValueStyle.type !== 'P_VALUE_STYLE_GP'
          || pValueStyle.decimalDigitCount !== 6)) return null;
    return {
      version: 1,
      type: 'descriptiveStatistics',
      analysisId: nativeId(sheet.uid),
      sourceSheetId: sheetIds[0],
      datasetIds: ids,
      sourceColumnIndexes: sourceIndexes,
      confidenceLevel: 0.95,
      fields: { sum: true, mean: true, meanCI: true, minMaxRange: true,
        ...(calc.median ? { median: true } : {}) }
    };
  }

  // Column Statistics has its own native schema. The verified mean-only
  // option reports N, mean, sample SD and SEM, with no hypothesis tests.
  function deriveColumnStatisticsRecipe({sheet, parameters, sourceTable, datasetIds, sourceSheetIds} = {}){
    const c = parameters?.content;
    const ids = Array.isArray(datasetIds) ? datasetIds.map(nativeId) : [];
    const sourceIds = Array.isArray(sourceTable?.datasetIds) ? sourceTable.datasetIds.map(nativeId) : [];
    const sheets = Array.isArray(sourceSheetIds) ? sourceSheetIds.map(nativeId) : [];
    const exact = (obj, expected) => obj && typeof obj === 'object' && !Array.isArray(obj)
      && Object.keys(obj).length === Object.keys(expected).length
      && Object.entries(expected).every(([key, value]) => Object.hasOwn(obj,key) && obj[key] === value);
    const indexes = ids.map(id => sourceIds.indexOf(id));
    if(sheet?.analysisClass !== 'COLUMN_STATISTICS' || sheet.isAllDataAnalyzed !== true
      || parameters?.$id !== 'analyses/column_statistics/parameters.schema.json'
      || sourceTable?.format !== 'column' || sourceTable?.dataFormat !== 'y_single'
      || !ids.length || ids.some(id => !id) || new Set(ids).size !== ids.length
      || sourceIds.some(id => !id) || new Set(sourceIds).size !== sourceIds.length
      || indexes.some(index => index < 0)
      || sheets.length !== 1 || sheets[0] !== nativeId(sourceTable.sheetId)
      || !c || !exact(c,{data:c.data,calc:c.calc,options:c.options,output:c.output})
      || !exact(c.data,{handleReplicatesAs:'AVERAGE'})
      || !c.calc || !exact(c.calc,{descriptiveStatistics:c.calc.descriptiveStatistics,
        normalityTests:c.calc.normalityTests,oneSampleTests:c.calc.oneSampleTests})
      || !exact(c.calc.descriptiveStatistics,{sum:false,mean:true,meanCI:false,
        coefficientOfVariation:false,skewnessAndKurtosis:false,minMaxRange:false,
        median:false,medianCI:false,percentiles:false,geometricMean:false,geometricMeanCI:false})
      || !exact(c.calc.normalityTests,{dAgostinoPearson:false,shaproWilks:false,kolmogorovSmirnov:false})
      || !exact(c.calc.oneSampleTests,{parametric:false,nonparametric:false,hypotheticalValue:0,usePrattMethod:false})
      || !exact(c.options,{confidenceLevel:95,percentileLevel:90})
      || !c.output || !exact(c.output,{significantDigitCount:4,pValueStyle:c.output.pValueStyle})
      || !exact(c.output.pValueStyle,{type:'P_VALUE_STYLE_GP',decimalDigitCount:6})) return null;
    return {version:1,type:'columnStatistics',analysisId:nativeId(sheet.uid),sourceSheetId:sheets[0],
      datasetIds:ids,sourceColumnIndexes:indexes,confidenceLevel:0.95,
      fields:{mean:true,sd:true,sem:true}};
  }

  // ROW_STATISTICS is a distinct native analysis schema. It must not be
  // inferred from a grouped graph's own summary or from Column Statistics.
  function deriveRowStatisticsRecipe({ sheet, parameters, sourceTable, datasetIds, sourceSheetIds } = {}){
    const ids = Array.isArray(datasetIds) ? datasetIds.map(nativeId) : [];
    const tableIds = Array.isArray(sourceTable?.datasetIds) ? sourceTable.datasetIds.map(nativeId) : [];
    const sheets = Array.isArray(sourceSheetIds) ? sourceSheetIds.map(nativeId) : [];
    const content = parameters?.content;
    const only = (object, keys) => object && typeof object === 'object'
      && !Array.isArray(object) && Object.keys(object).every(key => keys.includes(key));
    if(sheet?.analysisClass !== 'ROW_STATISTICS'
      || parameters?.$id !== 'analyses/row_statistics/parameters.schema.json'
      || sheet.isAllDataAnalyzed !== true
      || sourceTable?.format !== 'grouped' || sourceTable?.dataFormat !== 'y_single'
      || !nativeId(sourceTable.rowTitlesDataSet)
      || sheets.length !== 1 || sheets[0] !== nativeId(sourceTable.sheetId)
      || ids.length < 2 || ids.length !== tableIds.length
      || new Set(ids).size !== ids.length
      || ids.some((id, index) => !id || id !== tableIds[index])
      || !only(content, ['data', 'calc', 'graph', 'options'])
      || !only(content.data, ['scope']) || content.data.scope !== 'TABLE'
      || !only(content.calc, ['statistics']) || content.calc.statistics !== 'MEAN_WITH_SD'
      || !only(content.graph, ['create']) || content.graph.create !== false
      || !only(content.options, ['confidenceLevel', 'percentileLevel'])
      || content.options.confidenceLevel !== 95 || content.options.percentileLevel !== 90) return null;
    return {
      version: 1, type: 'rowStatistics',
      analysisId: nativeId(sheet.uid), sourceSheetId: sheets[0],
      datasetIds: ids, rowTitlesDataSetId: nativeId(sourceTable.rowTitlesDataSet),
      scope: 'TABLE', statistic: 'MEAN_WITH_SD',
      confidenceLevel: 95, percentileLevel: 90
    };
  }

  // Box adds blank minimum-grid padding after a complete native import.
  // Padding is not another Prism observation; new nonblank cells outside the
  // original source-map geometry are a schema change and must be rebound.
  function matchesRowStatisticsGrid(matrix, sourceWidth){
    return Array.isArray(matrix) && matrix.length >= 3
      && Number.isInteger(sourceWidth) && sourceWidth > 0
      && matrix.every((row, index) => Array.isArray(row)
        && row.length >= sourceWidth
        && row.every((value, column) => (index < 3 && column < sourceWidth)
          || value === '' || value == null));
  }

  // This is the shared *source-to-view* boundary. Grouped Prism datasets are
  // projected into Box in presentation order (often reversed), with row titles
  // in the second header and observations in the third row. Resolve every
  // sample by native dataset UUID + native row, never by a display index or
  // by comparing numeric values. The bounded coordinate recipe is persisted
  // for independent DataViews replay; the original source map remains in the
  // Prism binding for native writes.
  function bindRowStatisticsSource(definition, binding, matrix){
    const native = definition?.settings;
    const source = binding?.sourceCellMap;
    const cells = source?.sourceCells;
    if(definition?.status !== 'supported' || native?.type !== 'rowStatistics'
      || binding?.dataSheetId !== native.sourceSheetId
      || source?.version !== 1 || !Array.isArray(cells) || cells.length !== 3
      || !Array.isArray(cells[0]) || cells[0].length === 0
      || cells.some(row => !Array.isArray(row) || row.length !== cells[0].length)
      || !matchesRowStatisticsGrid(matrix, cells[0].length)
      || !Array.isArray(native.datasetIds) || native.datasetIds.length < 2
      || !Array.isArray(binding?.datasetIds)
      || native.datasetIds.length !== binding.datasetIds.length
      || new Set(binding.datasetIds).size !== binding.datasetIds.length
      || native.datasetIds.some(id => !binding.datasetIds.includes(id))) return null;

    const datasets = new Set(native.datasetIds);
    const titles = new Map();
    const observations = new Map();
    const nativeRows = new Set();
    const anchors = new Map();
    for(let row = 0; row < cells.length; row++){
      for(let col = 0; col < cells[row].length; col++){
        const ref = cells[row][col];
        if(!ref) continue;
        const uid = nativeId(ref.datasetUid);
        if(row === 0 && ref.role === 'y' && datasets.has(uid)){
          if(ref.row !== null || anchors.has(uid)) return null;
          anchors.set(uid, col);
        }else if(row === 1 && ref.role === 'row-title'
          && uid === native.rowTitlesDataSetId){
          if(!Number.isInteger(ref.row) || ref.row < 0) return null;
          const label = String(matrix[row][col] ?? '').trim();
          if(!label || (titles.has(ref.row) && titles.get(ref.row) !== label)) return null;
          titles.set(ref.row, label);
        }else if(row === 2 && ref.role === 'y' && datasets.has(uid)){
          if(!Number.isInteger(ref.row) || ref.row < 0) return null;
          const key = `${uid}:${ref.row}`;
          if(observations.has(key)) return null;
          observations.set(key, { row, col });
          nativeRows.add(ref.row);
        }else{
          // The exact TABLE/y_single profile has no other source-backed cells.
          return null;
        }
      }
    }
    const rows = [...nativeRows].sort((a,b) => a-b);
    if(anchors.size !== datasets.size || !rows.length || titles.size !== rows.length
      || rows.some((row, i) => row !== i)
      || new Set(titles.values()).size !== rows.length
      || observations.size !== rows.length * datasets.size) return null;
    const selected = native.datasetIds.map(uid => anchors.get(uid));
    if(selected.some(col => !Number.isInteger(col))) return null;
    const orderedRows = rows.map(sourceRow => ({
      sourceRow, label: titles.get(sourceRow),
      cells: native.datasetIds.map(uid => observations.get(`${uid}:${sourceRow}`))
    }));
    if(orderedRows.some(row => row.cells.some(cell => !cell))) return null;
    // Header guard prevents a future source replacement with the same matrix
    // dimensions from silently reusing old dataset/condition coordinates.
    const headers = [0, 1].map(row => matrix[row].map(value => String(value ?? '')));
    return { ...native, sourceColumnIndexes: selected, sourceWidth: cells[0].length,
      rows: orderedRows, headers };
  }

  function computeRowStatisticsView(matrix, spec, exclusions = null){
    const error = reason => ({ ok: false, error: reason });
    if(spec?.type !== 'rowStatistics' || spec.version !== 1
      || spec.scope !== 'TABLE' || spec.statistic !== 'MEAN_WITH_SD'
      || spec.confidenceLevel !== 95 || spec.percentileLevel !== 90
      || !nativeId(spec.analysisId) || !nativeId(spec.sourceSheetId)
      || !nativeId(spec.rowTitlesDataSetId)
      || !Array.isArray(spec.datasetIds) || spec.datasetIds.length < 2
      || spec.datasetIds.some(id => !nativeId(id))
      || new Set(spec.datasetIds).size !== spec.datasetIds.length
      || !Array.isArray(spec.rows) || !spec.rows.length
      || !Array.isArray(spec.sourceColumnIndexes)
      || spec.sourceColumnIndexes.length !== spec.datasetIds.length
      || new Set(spec.sourceColumnIndexes).size !== spec.datasetIds.length
      || spec.sourceColumnIndexes.some(col => !Number.isInteger(col) || col < 0)
      || !Array.isArray(spec.headers) || spec.headers.length !== 2
      || !matchesRowStatisticsGrid(matrix, spec.sourceWidth)
      || spec.headers.some((header, i) => !Array.isArray(header)
        || !Array.isArray(matrix[i]) || header.length !== matrix[i].length
        || header.some((value, col) => value !== String(matrix[i][col] ?? '')))){
      return error('row-statistics-source-or-settings-mismatch');
    }
    if(exclusions && (typeof exclusions !== 'object' || Array.isArray(exclusions)
      || Object.keys(exclusions).some(key => !['rows', 'cols', 'cells'].includes(key))
      || ['rows', 'cols', 'cells'].some(key => exclusions[key] != null && !Array.isArray(exclusions[key])))){
      return error('row-statistics-exclusions-unsupported');
    }
    const included = exclusions && (exclusions.rows?.length || exclusions.cols?.length || exclusions.cells?.length)
      ? Shared.hot?.applyExclusionsToMatrix?.(matrix, exclusions) : matrix;
    if(!Array.isArray(included)) return error('row-statistics-exclusions-unavailable');
    const model = Shared.boxStatsModel;
    if(typeof model?.computeTraceSummary !== 'function') return error('existing-box-summary-engine-unavailable');
    const data = [['Row title', 'Mean', 'SD', 'N']];
    const usedCells = new Set();
    for(const [index, row] of spec.rows.entries()){
      if(row?.sourceRow !== index || !String(row.label || '').trim()
        || !Array.isArray(row.cells) || row.cells.length !== spec.datasetIds.length) return error('row-statistics-source-map-invalid');
      const values = [];
      for(const cell of row.cells){
        if(!cell || cell.row !== 2 || !Number.isInteger(cell.col)
          || cell.col < 0 || cell.col >= matrix[2].length
          || usedCells.has(cell.col)) return error('row-statistics-source-map-invalid');
        usedCells.add(cell.col);
        const value = numericObservation(included[2]?.[cell.col]);
        if(value === null){
          // A blank included source cell is not an exclusion. Its native
          // analysis result cannot be inferred from the exact complete-data
          // profile; fail instead of silently reducing its sample size.
          const masked = exclusions?.rows?.includes(2) || exclusions?.cols?.includes(cell.col)
            || exclusions?.cells?.some(entry => Array.isArray(entry)
              ? entry[0] === 2 && entry[1] === cell.col
              : entry?.row === 2 && entry?.col === cell.col);
          if(!masked) return error('row-statistics-source-contains-missing-value');
          continue;
        }
        if(!Number.isFinite(value)) return error('row-statistics-source-contains-nonnumeric-value');
        values.push(value);
      }
      if(values.length < 2) return error('row-statistics-needs-two-observations-per-row');
      const summary = model.computeTraceSummary(values, { quartileMethod: 'prism' });
      if(summary.count !== values.length || !Number.isFinite(summary.mean)
        || !Number.isFinite(summary.sd)) return error('row-statistics-mean-or-sd-unavailable');
      data.push([row.label, summary.mean, summary.sd, summary.count]);
    }
    return { ok: true, data, summary: {
      analysisId: spec.analysisId, sourceSheetId: spec.sourceSheetId,
      datasetIds: spec.datasetIds.slice(), statistic: spec.statistic
    } };
  }

  function computeDescriptiveStatisticsView(matrix, recipe, exclusions = null){
    const spec = recipe && typeof recipe === 'object' ? recipe : null;
    const columnStatistics = spec?.type === 'columnStatistics';
    const fields = spec?.fields;
    const validFields = fields && typeof fields === 'object' && !Array.isArray(fields)
      && (columnStatistics
        ? Object.keys(fields).length === 3 && ['mean','sd','sem'].every(key => fields[key] === true)
        : !Object.keys(fields).some(key => !['sum','mean','meanCI','minMaxRange','median'].includes(key))
          && (!Object.hasOwn(fields,'median') || fields.median === true)
          && ['sum','mean','meanCI','minMaxRange'].every(key => fields[key] === true));
    if(!spec || (!columnStatistics && spec.type !== 'descriptiveStatistics') || spec.version !== 1
      || !Array.isArray(matrix) || matrix.length < 2
      || !Array.isArray(spec.datasetIds) || !Array.isArray(spec.sourceColumnIndexes)
      || spec.datasetIds.length < 1 || spec.datasetIds.length !== spec.sourceColumnIndexes.length
      || !spec.datasetIds.every((id, index) => nativeId(id)
        && Number.isInteger(spec.sourceColumnIndexes[index]) && spec.sourceColumnIndexes[index] >= 0)
      || new Set(spec.datasetIds.map(nativeId)).size !== spec.datasetIds.length
      || new Set(spec.sourceColumnIndexes).size !== spec.sourceColumnIndexes.length
      || !Number.isFinite(spec.confidenceLevel) || spec.confidenceLevel !== 0.95
      || !validFields){
      return { ok: false, error: 'unsupported-descriptive-statistics-source' };
    }
    let included = matrix;
    if(exclusions && (exclusions.rows?.length || exclusions.cols?.length || exclusions.cells?.length)){
      included = Shared.hot?.applyExclusionsToMatrix?.(matrix, exclusions);
      if(!Array.isArray(included)) return { ok: false, error: 'descriptive-exclusions-unavailable' };
    }
    const model = Shared.boxStatsModel;
    if(typeof model?.computeTraceSummary !== 'function'
      || (!columnStatistics && typeof model?.tTestOneSample !== 'function')){
      return { ok: false, error: 'existing-box-summary-engine-unavailable' };
    }
    const headings = spec.sourceColumnIndexes.map(index => String(matrix[0]?.[index] ?? `Column ${index + 1}`));
    const rows = [
      ['Statistic', ...headings],
      ...(columnStatistics
        ? [['Number of values'],['Mean'],['Std. Deviation'],['Std. Error of Mean']]
        : [['n'],['Sum'],['Mean'],['Mean CI lower'],['Mean CI upper'],
          ['Minimum'],['Maximum'],['Range'],...(fields.median ? [['Median']] : [])])
    ];
    const metrics = rows.slice(1);
    for(let selected = 0; selected < spec.sourceColumnIndexes.length; selected += 1){
      const column = spec.sourceColumnIndexes[selected];
      const values = [];
      for(let row = 1; row < included.length; row += 1){
        const raw = included[row]?.[column];
        const value = numericObservation(raw);
        if(value === null) continue;
        if(!Number.isFinite(value)) return { ok: false, error: 'descriptive-source-contains-nonnumeric-value' };
        values.push(value);
      }
      if(values.length < 2) return { ok: false, error: 'descriptive-source-needs-two-values' };
      const summary = model.computeTraceSummary(values, { quartileMethod: 'prism' });
      let results;
      if(columnStatistics){
        results = [summary.count,summary.mean,summary.sd,summary.sd / Math.sqrt(summary.count)];
      }else{
        const meanCi = model.tTestOneSample(values, 0, {ciLevel:spec.confidenceLevel,alternative:'two-sided'});
        if(!Number.isFinite(meanCi.ciLow) || !Number.isFinite(meanCi.ciHigh)){
          return {ok:false,error:'mean-confidence-interval-unavailable'};
        }
        results = [summary.count,summary.sum,summary.mean,meanCi.ciLow,meanCi.ciHigh,
          summary.min,summary.max,summary.max-summary.min,...(fields.median?[summary.median]:[])];
      }
      if(!results.every(Number.isFinite)) return {ok:false,error:'descriptive-statistics-result-unavailable'};
      results.forEach((value,index) => {metrics[index].push(value);});
    }
    return { ok: true, data: rows, summary: {
      analysisId: nativeId(spec.analysisId), sourceSheetId: nativeId(spec.sourceSheetId),
      datasetIds: spec.datasetIds.map(nativeId), confidenceLevel: spec.confidenceLevel,
      fields: cloneJson(spec.fields)
    } };
  }

  // Native Prism transformations are computation recipes, not editable result
  // sheets. Keep this translator deliberately exact: unknown active operations
  // must not be silently replaced with Graphitix defaults.
  // Translate a native scalar equation into the ordinary transformation
  // vocabulary. Only single-variable, deterministic, pointwise expressions
  // are admitted: Prism's cross-column, random, conditional and row-changing
  // operations need their own independently verified native capabilities.
  function nativeScalarTransform(expression, axis, constant){
    const text = String(expression || '').replace(/\s+/g, '').toUpperCase();
    const variable = axis.toUpperCase();
    const log = base => ({ type: 'log', base, pseudoCount: 0 });
    if(text === `LOG10(${variable})` || text === `LOG(${variable})`) return log(10);
    if(text === `LOG2(${variable})`) return log(2);
    if(text === `LN(${variable})`) return log(Math.E);
    if(text === variable) return { type: 'identity' };
    const number = typeof constant === 'number' && Number.isFinite(constant) ? constant : null;
    if(number !== null){
      if(text === `${variable}*K`) return { type: 'scale', factor: number };
      if(text === `${variable}/K` && number !== 0) return { type: 'divide', divisor: number };
      if(text === `${variable}+K`) return { type: 'add', value: number };
      if(text === `${variable}-K`) return { type: 'subtract', value: number };
    }
    const functions = {
      [`SQR(${variable})`]: 'x^2', [`${variable}^2`]: 'x^2',
      [`SQRT(${variable})`]: 'sqrt(x)', [`EXP(${variable})`]: 'exp(x)',
      [`10^${variable}`]: '10^x', [`2^${variable}`]: '2^x',
      [`1/${variable}`]: '1/x', [`ABS(${variable})`]: 'abs(x)',
      [`SIN(${variable})`]: 'sin(x)', [`COS(${variable})`]: 'cos(x)',
      [`TAN(${variable})`]: 'tan(x)', [`ARCSIN(${variable})`]: 'asin(x)',
      [`-1*LOG10(${variable})`]: '-1*log10(x)'
    };
    if(number !== null && text === `${variable}^K`) return { type: 'custom', expression: `x^(${number})` };
    return Object.hasOwn(functions, text) ? { type: 'custom', expression: functions[text] } : null;
  }

  function deriveNativeTransformSettings(sheet, parameters, sourceTable, datasetIds){
    const content = parameters?.content || {};
    const calc = content.calc || {};
    const standard = calc.standardFunction || {};
    const data = content.data || {};
    const graph = content.graph || {};
    const only = (object, keys) => object && typeof object === 'object'
      && !Array.isArray(object) && Object.keys(object).every(key => keys.includes(key));
    const format = sourceTable?.format;
    const raw = ['y_replicates', 'y_single'].includes(sourceTable?.dataFormat);
    const summary = ['y_sd', 'y_se', 'y_sd_n', 'y_se_n'].includes(sourceTable?.dataFormat);
    if(sheet?.analysisClass !== 'TRNSFORM' || sheet.isAllDataAnalyzed !== true
      || parameters?.$id !== 'analyses/transform/parameters.schema.json'
      || !['xy', 'column', 'grouped'].includes(format) || (!raw && !summary)
      || !Array.isArray(datasetIds) || !datasetIds.length
      || !only(content, ['data', 'calc', 'graph'])
      || !only(data, ['handleReplicatesAs'])
      || !['INDIVIDUAL', 'AVERAGE'].includes(data.handleReplicatesAs)
      || !only(calc, ['transformType', 'standardFunction', 'specialFunction',
        'userDefinedXFunction', 'userDefinedYFunction'])
      || !only(graph, ['create']) || typeof graph.create !== 'boolean') return null;

    const operations = [];
    if(calc.transformType === 'STANDARD'){
      const x = standard.xTransform || {};
      const y = standard.yTransform || {};
      if(!only(standard, ['interchangeXY', 'xTransform', 'yTransform', 'handleSDAs'])
        || standard.interchangeXY !== false
        || !only(x, ['enabled', 'function', 'k'])
        || !only(y, ['enabled', 'function', 'kSameForAll', 'k', 'kList'])
        || typeof x.enabled !== 'boolean' || typeof y.enabled !== 'boolean') return null;
      for(const [target, option] of [['x', x], ['y', y]]){
        if(!option.enabled) continue;
        // A per-dataset K is not a uniform column transform. Do not silently
        // apply the global constant to every series.
        if(target === 'y' && option.kSameForAll !== true && /K/.test(String(option.function))) return null;
        const spec = nativeScalarTransform(option.function, target, option.k);
        if(!spec) return null;
        operations.push({ target, transformSpec: spec });
      }
    }else if(['USER_DEFINED_X', 'USER_DEFINED_Y'].includes(calc.transformType)){
      const target = calc.transformType === 'USER_DEFINED_X' ? 'x' : 'y';
      const definition = target === 'x' ? calc.userDefinedXFunction : calc.userDefinedYFunction;
      if(!only(definition, ['name', 'definition', 'parameters'])
        || !only(definition.parameters, [])) return null;
      const match = String(definition.definition || '').trim().match(/^([XY])\s*=\s*([^\r\n=]+)$/i);
      if(!match || match[1].toLowerCase() !== target) return null;
      const spec = nativeScalarTransform(match[2], target);
      if(!spec) return null;
      operations.push({ target, transformSpec: spec });
    }else return null;

    if(!operations.length || operations.some(op => op.target === 'x' && (format !== 'xy' || !sourceTable.xDataSet))) return null;
    const hasY = operations.some(op => op.target === 'y');
    // Replicate averaging is relevant only when Y actually changes. A
    // transform of X alone preserves every replicate and its missingness.
    if(hasY && sourceTable.dataFormat === 'y_replicates' && data.handleReplicatesAs !== 'INDIVIDUAL') return null;
    // Exact affine propagation preserves mean, SD/SEM and sample size.
    // Nonlinear Y transforms require a different uncertainty representation.
    if(summary && operations.some(op => op.target === 'y'
      && !['identity', 'scale', 'divide', 'add', 'subtract'].includes(op.transformSpec.type))) return null;
    const target = operations.length === 1 ? operations[0].target : 'xy';
    return { test: 'transform', target,
      ...(operations.length === 1 ? { transformSpec: operations[0].transformSpec } : { operations }),
      datasetIds: datasetIds.slice(),
      ...(sourceTable.xDataSet ? { inputXDatasetId: String(sourceTable.xDataSet) } : {}) };
  }

  function isNativeLogXTransform(settings){
    return settings?.target === 'x' && settings.transformSpec?.type === 'log'
      && settings.transformSpec.base === 10 && settings.transformSpec.pseudoCount === 0;
  }

  // The regression is defined on the *transformed* log10 X coordinates.
  // This verified native analysis authorizes Graphitix's independently
  // computed 4PL curve AND its extra-sum-of-squares F profile intervals.
  // The native Prism numerical fit and intervals are never imported.
  function deriveLogAgonistCurveRecipe(analysis, transformedDatasetIds){
    const content = analysis?.parameters?.content || {};
    const equation = content.model?.equation || {};
    const method = content.method || {};
    const confidence = content.confidence || {};
    const data = content.data || {};
    const graph = content.graph || {};
    const expectedEquation = 'Y=Bottom + (Top-Bottom)/(1+10^((LogEC50-X)*HillSlope))';
    const datasetIds = Array.isArray(transformedDatasetIds) ? transformedDatasetIds : [];
    const seeds = content.model?.initialValues || {};
    const parameterNames = ['Bottom', 'Top', 'LogEC50', 'HillSlope'];
    if(analysis?.analysisClass !== 'NONLINEAR_REGRESSION'
      || analysis.parameters?.$id !== 'analyses/nonlinear_regression/parameters.schema.json'
      || analysis.raw?.isAllDataAnalyzed !== true
      || equation.name !== 'log(agonist) vs. response -- Variable slope (four parameters)'
      || String(equation.definition || '').trim() !== expectedEquation
      || JSON.stringify(equation.parameters) !== JSON.stringify(parameterNames)
      || !datasetIds.length || new Set(datasetIds).size !== datasetIds.length
      || data.handleReplicatesAs !== 'INDIVIDUAL'
      || data.range?.minX?.enabled !== false || data.range?.maxX?.enabled !== false
      || method.fittingMethod !== 'LS' || method.weighting?.type !== 'NO_WEIGHTING'
      || method.outliers?.method !== 'DO_NOT_HANDLE'
      || content.modelComparison?.type !== 'NO_COMPARISON'
      || content.interpolation?.enabled !== false
      || graph.curveBands?.type !== 'NONE'
      || Object.keys(content.model?.constraints || {}).length
      || confidence.ciMethod !== 'PROFILE_LIKELIHOOD'
      || confidence.calcCI !== true || confidence.confidenceLevel !== 95
      || Object.values(content.flagging || {}).some(flag => flag?.enabled === true)){
      return null;
    }
    const declarations = Array.isArray(analysis.raw?.inputDataSets)
      ? analysis.raw.inputDataSets : [];
    if(declarations.length !== datasetIds.length
      || declarations.some((entry, index) => nativeId(entry) !== datasetIds[index])) return null;
    const entries = parameterNames.map(name => seeds[name]);
    if(entries.some(values => !Array.isArray(values) || values.length !== datasetIds.length)) return null;
    // Prism's merged-project copy operation can regenerate analysis input UUIDs
    // while leaving *initial-guess* column UUIDs unchanged. Only for a complete
    // mismatch do we permit a strict position/title remap. Mixed or ambiguous
    // IDs are not evidence of an equivalent dataset and must fail closed.
    const seedUids = entries[0].map(item => nativeId(item?.dataSet?.col));
    const useNativeIds = seedUids.length === new Set(seedUids).size
      && datasetIds.every(id => seedUids.includes(id));
    const remappedCopy = !useNativeIds
      && seedUids.length === new Set(seedUids).size
      && seedUids.every(id => id && !datasetIds.includes(id));
    if(!useNativeIds && !remappedCopy) return null;
    const initialValuesByDataset = {};
    for(const [index, id] of datasetIds.entries()){
      const initial = {};
      for(const [parameterIndex, name] of parameterNames.entries()){
        const values = entries[parameterIndex];
        const item = useNativeIds
          ? values.find(value => nativeId(value?.dataSet?.col) === id)
          : values.find(value => nativeId(value?.dataSet?.col) === seedUids[index]);
        const col = item?.dataSet?.col;
        if(!item || item.isAuto !== true || !Number.isFinite(item.value)
          || (remappedCopy && (Number(col?.idx) !== index
            || String(col?.title || '').trim() !== String(declarations[index]?.title || '').trim()
            || nativeId(col) !== seedUids[index]))) return null;
        initial[name === 'LogEC50' ? 'LogIC50' : name] = item.value;
      }
      initialValuesByDataset[id] = initial;
    }
    return {
      analysisId: analysis.uid, modelId: 'doseResponse4pl', xScale: 'log10',
      method: 'ols', confidenceLevel: 95, parameterConfidenceMethod: 'profile-likelihood',
      datasetIds: datasetIds.slice(), initialValuesByDataset,
      // Native plot IDs identify the associated curves, but the curve values
      // are always independently fitted by Graphitix from source observations.
      curvePointCount: Math.max(2, Math.min(1000, Number(graph.curve?.pointCount) || 160))
    };
  }

  function deriveRegressionSettings(sheet, parameters, datasetIds){
    const content = parameters?.content || {};
    const model = content.model || {};
    const equation = model.equation || {};
    const method = content.method || {};
    const confidence = content.confidence || {};
    const graph = content.graph || {};
    if(sheet?.analysisClass !== 'NONLINEAR_REGRESSION'
      || parameters?.$id !== 'analyses/nonlinear_regression/parameters.schema.json'
      || !Array.isArray(datasetIds) || datasetIds.length < 1
      || equation.name !== 'Sigmoidal, 4PL, X is concentration'){
      return null;
    }
    return {
      test: 'nonlinear-regression',
      modelId: 'doseResponse4pl',
      equationName: String(equation.name),
      equationDefinition: String(equation.definition || ''),
      xScale: equation.name === 'Sigmoidal, 4PL, X is concentration'
        ? 'raw-concentration' : 'log10',
      parameterNames: Array.isArray(equation.parameters) ? equation.parameters.slice() : [],
      datasetIds: datasetIds.slice(),
      handleReplicatesAs: content.data?.handleReplicatesAs || null,
      range: cloneJson(content.data?.range || null),
      initialValues: cloneJson(model.initialValues || null),
      constraints: cloneJson(model.constraints || null),
      fittingMethod: method.fittingMethod || null,
      weighting: cloneJson(method.weighting || null),
      outliers: cloneJson(method.outliers || null),
      convergence: cloneJson(method.convergence || null),
      confidence: cloneJson(confidence),
      diagnostics: cloneJson(content.diagnostics || null),
      curve: cloneJson(graph.curve || null),
      curveBands: cloneJson(graph.curveBands || null)
    };
  }

  function deriveSimpleLinearRegressionSettings(sheet, parameters, datasetIds){
    const content = parameters?.content || {};
    const data = content.data || {};
    const model = content.model || {};
    const calc = content.calc || {};
    const graph = content.graph || {};
    const range = graph.regressionLineRange || {};
    const bands = graph.regressionLineBands || {};
    if(sheet?.analysisClass !== 'SIMPLE_LINEAR_REGRESSION'
      || parameters?.$id !== 'analyses/simple_linear_regression/parameters.schema.json'
      || !Array.isArray(datasetIds) || datasetIds.length < 1
      || !['AVERAGE', 'INDIVIDUAL'].includes(data.handleReplicatesAs)
      || model.constrainLineToFixedPoint !== false
      || typeof calc.interpolation !== 'boolean'
      || calc.modelComparisonTest !== false
      || calc.departureFromLinearityTest !== false
      || graph.residualPlot !== false
      || !['NONE','CONFIDENCE','PREDICTION'].includes(bands.type)
      || !range.minX || !range.maxX
      || range.minX.isAuto !== true || range.maxX.isAuto !== true){
      return null;
    }
    return {
      test: 'linear-regression',
      modelId: 'linear',
      datasetIds: datasetIds.slice(),
      handleReplicatesAs: data.handleReplicatesAs,
      constrainLineToFixedPoint: false,
      fixedPoint: cloneJson(model.fixedPoint || null),
      confidence: {
        x: cloneJson(calc.xCI || null),
        y: cloneJson(calc.yCI || null),
        level: Number.isFinite(Number(bands.level)) ? Number(bands.level) : null
      },
      range: cloneJson(range),
      curveBands: cloneJson(bands)
    };
  }

  function deriveSurvivalSettings(sheet, parameters, datasetIds){
    const content = parameters?.content || {};
    const calc = content.calc || {};
    const graph = content.graph || {};
    const allowedCalc = new Set([
      'twoGroupsLogrankTest', 'twoGroupsGehanBreslowWilcoxonTest',
      'logrankTest', 'logrankTestForTrend', 'gehanBreslowWilcoxonTest',
      'logrankTestMethod', 'logrankTestForTrendMethod', 'tabulate',
      'probabilityAs', 'ciMethod', 'ciLevel'
    ]);
    const allowedGraph = new Set(['showCensoredSubjects', 'errorBars', 'showNumberAtRiskTable']);
    if(sheet?.analysisClass !== 'SURVIVAL'
      || parameters?.$id !== 'analyses/survival/parameters.schema.json'
      || content?.data?.eventCode !== 1 || content?.data?.censorCode !== 0
      || Object.keys(calc).some(key => !allowedCalc.has(key))
      || Object.keys(graph).some(key => !allowedGraph.has(key))
      || calc.tabulate !== 'EVENT' || calc.probabilityAs !== 'PERCENTAGE'
      || typeof graph.showCensoredSubjects !== 'boolean'
      || (graph.showNumberAtRiskTable !== undefined && typeof graph.showNumberAtRiskTable !== 'boolean')
      || graph.errorBars !== 'NONE'
      || !Array.isArray(datasetIds) || datasetIds.length < 1){
      return null;
    }
    return {
      test: 'survival', eventCode: 1, censorCode: 0,
      datasetIds: datasetIds.slice(),
      comparison: {
        logrank: calc.logrankTest === true,
        gehanBreslowWilcoxon: calc.gehanBreslowWilcoxonTest === true,
        trend: calc.logrankTestForTrend === true,
        method: calc.logrankTestMethod || null,
        trendMethod: calc.logrankTestForTrendMethod || null
      },
      confidenceMethod: calc.ciMethod || null,
      confidenceLevel: Number.isFinite(Number(calc.ciLevel)) ? Number(calc.ciLevel) / 100 : null,
      probabilityAs: calc.probabilityAs,
      showCensoredSubjects: graph.showCensoredSubjects === true,
      showRiskTable: graph.showNumberAtRiskTable === true,
      errorBars: graph.errorBars || null
    };
  }

  const writableRocRateConfidenceMethods = Object.freeze({
    'clopper-pearson': 'CLOPPER_PEARSON', wilson: 'WILSON'
  });
  const rocRateConfidenceMethods = nativeEnum({
    ...writableRocRateConfidenceMethods, 'wilson-brown': 'WILSON_BROWN'
  });

  function deriveRocSettings(sheet, parameters, datasetIds){
    const content = parameters?.content || {};
    const data = content.data || {};
    const options = content.options || {};
    const confidenceMethod = String(options.confidenceMethod || '').toUpperCase();
    const confidenceLevel = Number(options.confidenceLevel);
    const inputDatasetIds = ['controlID', 'patientID']
      .map(key => nativeId(data[key]?.col?.uid))
      .filter(Boolean);
    // This projection currently understands only these ROC options. Extra
    // active settings must remain in the native descriptor, not silently
    // inherit Graphitix defaults in a seemingly valid mapped analysis.
    if(sheet?.analysisClass !== 'ROC_CURVE'
      || parameters?.$id !== 'analyses/roc_curve/parameters.schema.json'
      || Object.keys(options).some(key => ![
        'confidenceMethod', 'confidenceLevel', 'reportResultsAs'
      ].includes(key))
      || !Array.isArray(datasetIds) || datasetIds.length !== 2
      || inputDatasetIds.length !== 2
      || inputDatasetIds.some(uid => !datasetIds.includes(uid))
      || rocRateConfidenceMethods.decode(confidenceMethod) === null
      || !Number.isFinite(confidenceLevel) || confidenceLevel <= 50 || confidenceLevel >= 100){
      return null;
    }
    return {
      test: 'roc',
      datasetIds: datasetIds.slice(),
      reportResultsAs: options.reportResultsAs || null,
      confidenceMethod,
      confidenceLevel: confidenceLevel / 100,
      // Prism's stored AUC CI is the untransformed AUC +/- z*SE interval;
      // this is separate from the binomial interval used for thresholds.
      aucConfidenceMethod: 'normal',
      // Empirical Hanley–McNeil Q terms and the uncorrected normal null
      // test were independently recovered from three native ROC curves.
      aucVarianceMethod: 'hanley-mcneil-empirical',
      aucHypothesisMethod: 'normal-null'
    };
  }

  // Shared read/inverse admission for ordinary all-vs-all correlation.
  // Source ownership and result-cache mutation are separate proofs.
  function decodeCorrelationRecipe(parameters){
    const c = parameters?.content;
    const onlyFields = (value, fields) => value && typeof value === 'object'
      && !Array.isArray(value) && Object.keys(value).every(key => fields.includes(key));
    const method = c?.experimentalDesign === 'NONPARAMETRIC' ? 'spearman'
      : c?.experimentalDesign === 'PARAMETRIC' ? 'pearson' : null;
    if(parameters?.$id !== 'analyses/correlation/parameters.schema.json' || !method
      || !onlyFields(c, ['experimentalDesign', 'pairwiseDesign', 'graph', 'options', 'output'])
      || !onlyFields(c.graph, ['heatMap']) || c.graph.heatMap !== true
      || !onlyFields(c.pairwiseDesign, ['type', 'controlID', 'selectedPairID'])
      || c.pairwiseDesign.type !== 'ALL_VS_ALL'
      || !onlyFields(c.options, ['excludeIncompleteRows', 'pValueTailType', 'confidenceLevel'])
      || typeof c.options.excludeIncompleteRows !== 'boolean'
      || c.options.pValueTailType !== 'P_VALUE_TWO_TAILED'
      || ![90, 95, 99].includes(c.options.confidenceLevel)
      || (c.output != null && !onlyFields(c.output, ['significantDigitCount', 'pValueStyle']))) return null;
    return { method, confidenceLevel: c.options.confidenceLevel,
      excludeIncompleteRows: c.options.excludeIncompleteRows };
  }

  // A native analysis recipe is a separate owner from a graph or table.
  // The field contract maps ordinary semantics to an existing JSON leaf;
  // neither result values nor arbitrary caller-provided JSON paths are writable.
  const confidencePercent = Object.freeze({
    decode: value => typeof value==='number' && Number.isFinite(value) && value>50 && value<100 ? value/100 : null,
    encode: value => typeof value==='number' && Number.isFinite(value) && value>0.5 && value<1
      ? Number((value*100).toPrecision(15)) : null
  });
  function nativeEnum(entries){
    const pairs=Object.entries(entries);
    return Object.freeze({
      decode: value=>pairs.find(([,native])=>native===value)?.[0]??null,
      encode: value=>Object.hasOwn(entries,value)?entries[value]:null
    });
  }
  // The graph is a correlation coefficient view, not a physical source
  // table. Verify the entire native result-view closure without consuming
  // a cached coefficient, confidence interval or p value.
  function validateCorrelationParameterOwner(analysis, {index, binding, graphSheet, lineage, payload}){
    const source=Shared.prismSourceModel.resolveEditableSourceTable(index,binding);
    const recipe=decodeCorrelationRecipe(analysis.parameters);
    const provenance=payload?.config?.prismDerivedResult;
    const ids=analysis.inputDatasetUids;
    const equalIds=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length
      && a.every((id,i)=>String(id)===String(b[i]));
    if(!source || source.format!=='column' || source.raw?.dataFormat!=='y_single'
      || !recipe||recipe.method!==payload?.config?.method||recipe.excludeIncompleteRows
      || !equalIds(source.raw.dataSets,ids)||!equalIds(binding.viewDatasetIds,ids)
      || provenance?.mode!=='analysis-result-linked-source'
      || provenance.sourceFormat!=='prism'||provenance.computation!=='graphitix-from-original-observations'
      || provenance.method!==recipe.method
      || provenance.analysisId!==analysis.uid||provenance.sourceSheetId!==source.sheetUid
      || provenance.graphId!==binding.graphId) return false;
    const views=analysis.resultViews;
    const tables=[...index.tablesByUid.values()].filter(table=>table.originAnalysisUid===analysis.uid);
    const roles=recipe.method==='spearman' ? [
      ['Spearman r',0,'y_single','0'], ['P values',1,'y_single','1'],
      ['Sample size',2,'y_single','3'], ['Confidence interval of rs',3,'text','4'],
      ['P value type',4,'text','2']
    ] : [
      ['Pearson r',0,'y_single','0'], ['P values',1,'y_single','1'],
      ['Sample size',2,'y_single','2'], ['Confidence interval of r',3,'text','3']
    ];
    if(views.length!==roles.length||tables.length!==roles.length) return false;
    const owned=new Set();
    for(const [name,viewIdx,format,declarationIndex] of roles){
      const matches=views.filter(view=>view.raw?.name===name&&view.raw.viewIdx===viewIdx
        && view.raw.uid===view.uid&&view.declaration?.uid===view.uid&&view.declaration.title===name
        && String(view.declaration.idx)===declarationIndex);
      if(matches.length!==1) return false;
      const view=matches[0];
      const candidates=tables.filter(table=>table.sheetUid===view.raw.dataSheet);
      if(candidates.length!==1) return false;
      const table=candidates[0];
      if(owned.has(table.uid)||table.kind!=='derived'||table.raw?.format!=='view'
        ||table.raw.dataFormat!==format||table.raw.dataSets?.length!==ids.length
        ||new Set(table.raw.dataSets).size!==ids.length) return false;
      owned.add(table.uid);
      if(viewIdx===0){
        if(view.raw.graphId!==graphSheet.fenID||!equalIds(table.raw.dataSets,graphSheet.inputDataSets)
          ||!lineage.inputs.every(input=>input.kind==='derived'
            &&equalIds(input.derivedTableUids,[table.uid])
            &&equalIds(input.sourceDatasetUids,ids))) return false;
      }else if(view.raw.graphId!==-1) return false;
    }
    return true;
  }

  const analysisParameterContracts=Object.freeze({
    ROC_CURVE:Object.freeze({
      schema:'analyses/roc_curve/parameters.schema.json',
      resultSchema:'analyses/roc_curve/results.schema.json',
      cachePolicy:'remove-owned-json-result',
      fields:Object.freeze({
        confidenceLevel:{path:['content','options','confidenceLevel'],codec:confidencePercent},
        rateCiMethod:{path:['content','options','confidenceMethod'],codec:nativeEnum(writableRocRateConfidenceMethods)}
      }),
      admit:analysis=>!!deriveRocSettings(analysis.raw,analysis.parameters,analysis.inputDatasetUids)
        // Import support does not certify native regeneration after hybrid parameter edits.
        && Object.values(writableRocRateConfidenceMethods).includes(analysis.parameters.content.options.confidenceMethod)
        && analysis.parameters.content.options.reportResultsAs==='PERCENTAGE'
        && analysis.raw.isAllDataAnalyzed===true
        && analysis.inputSheets.length===1
    }),
    // Archive-level native correlation evidence exists. Its ordinary owner
    // projection is not certified by the parameter transaction.
    CORRELATION:Object.freeze({
      validateOwner:validateCorrelationParameterOwner,
      parameterCachePolicy:'remove-owned-binary-parameters',
      allowAbsentResultCache:true,
      schema:'analyses/correlation/parameters.schema.json',
      resultSchema:'analyses/correlation/results.schema.json',
      cachePolicy:'remove-owned-json-result',
      fields:Object.freeze({
        confidenceLevel:{path:['content','options','confidenceLevel'],codec:confidencePercent},
        method:{path:['content','experimentalDesign'],codec:nativeEnum({
          spearman:'NONPARAMETRIC',pearson:'PARAMETRIC'
        })}
      }),
      admit:analysis=>analysis.raw?.isAllDataAnalyzed===true && analysis.inputSheets.length===1
        && analysis.inputDatasetUids.length>=2
        && new Set(analysis.inputDatasetUids).size===analysis.inputDatasetUids.length
        && analysis.inputDatasetUids.every(uid=>typeof uid==='string' && uid.length>0)
        && decodeCorrelationRecipe(analysis.parameters)?.excludeIncompleteRows===false
    })
  });

  function readAnalysisParameterFields(analysis){
    if(!Object.hasOwn(analysisParameterContracts,analysis?.analysisClass)) return null;
    const contract=analysisParameterContracts[analysis.analysisClass];
    if(!contract||analysis.parameters?.$id!==contract.schema
      || analysis.parameters?.['@class']!=='AnalysisParameters'
      || !Array.isArray(analysis.inputSheets)||!Array.isArray(analysis.inputDatasetUids)
      || !contract.admit(analysis)) return null;
    const values={};
    for(const [key,field] of Object.entries(contract.fields)){
      const native=field.path.reduce((obj,part)=>obj?.[part],analysis.parameters);
      const value=field.codec.decode(native);
      if(value===null) return null;
      values[key]=value;
    }
    return {values};
  }

  function validateAnalysisParameterOwner(analysis, context){
    const contract=analysisParameterContracts[analysis?.analysisClass];
    return !!readAnalysisParameterFields(analysis)
      && (!contract.validateOwner || contract.validateOwner(analysis,context));
  }

  // Only recipes whose source-data changes immediately regenerate both
  // result JSON and result tables on native open. Parameter-only evidence
  // is deliberately not enough to qualify a source-data transaction.
  // A fitted graph must prove both the observed and generated plot against
  // native dataset identity and independent binary presentation records.
  // This structural evidence does not grant statistical or write authority.
  function resolveNativeOlsPlotWitness(native, nativeGraphIds, sourceTable, bin){
    if(!sourceTable || !Array.isArray(nativeGraphIds)) return null;
    if(native?.sourceStatus !== 'mixed-source-derived'
      || native?.plotBindingStatus !== 'complete'
      || native?.nativeFamily !== 'series'
      || native?.sourceTableOwners?.length !== 1
      || native.sourceTableOwners[0] !== sourceTable.uid
      || native.plots?.length !== 2) return null;
    const observed = native.plots.filter(plot => plot.sourceRole === 'source');
    const curves = native.plots.filter(plot => plot.sourceRole === 'derived');
    if(observed.length !== 1 || curves.length !== 1
      || native.plots.some(plot => plot.status !== 'native-id-verified')
      || typeof observed[0].presentation?.connectLines !== 'boolean'
      || observed[0].presentation?.symbolVisible !== true
      || curves[0].presentation?.connectLines !== true
      || curves[0].presentation?.symbolVisible !== false
      || curves[0].upstreamNativeAnalyses?.length !== 1) return null;
    const analysisId = curves[0].upstreamNativeAnalyses[0];
    if(native.analysisUids?.length !== 1 || native.analysisUids[0] !== analysisId) return null;
    if(nativeGraphIds.length !== 2 || new Set(nativeGraphIds).size !== 2
      || new Set(native.plots.map(plot => plot.datasetUid)).size !== 2
      || nativeGraphIds.some(uid => !native.plots.some(plot => plot.datasetUid === uid))) return null;
    const sourceIds = Array.isArray(sourceTable.dataSets) ? sourceTable.dataSets : [];
    const sourceIndex = sourceIds.indexOf(observed[0].datasetUid);
    if(sourceIndex < 0 || !sourceTable.xDataSet) return null;
    if(bin?.graphFamilyEvidence?.evidence?.plotCount !== 2
      || !Array.isArray(bin.seriesStyles) || bin.seriesStyles.length !== 2
      || !Array.isArray(bin.seriesConnections) || bin.seriesConnections.length !== 2
      || !Array.isArray(bin.seriesPlotModes) || bin.seriesPlotModes.length !== 2) return null;
    const byPlot = records => new Map(records.map(item => [item.plotObjectId, item]));
    const styles = byPlot(bin.seriesStyles);
    const lines = byPlot(bin.seriesConnections);
    const modes = byPlot(bin.seriesPlotModes);
    if([styles, lines, modes].some(map => map.size !== 2)
      || native.plots.some(plot => !styles.has(plot.plotObjectId)
        || !lines.has(plot.plotObjectId) || !modes.has(plot.plotObjectId))
      || lines.get(observed[0].plotObjectId).connectLines !== observed[0].presentation.connectLines
      || lines.get(curves[0].plotObjectId).connectLines !== true
      || styles.get(observed[0].plotObjectId).symbolVisible !== true
      || styles.get(curves[0].plotObjectId).symbolVisible !== false) return null;
    const connected=observed[0].presentation.connectLines;
    if(connected){
      // The desktop-certified connected profile has individual observations
      // with connected row means, and one independently generated fit curve.
      const sourceMode=modes.get(observed[0].plotObjectId);
      const fitMode=modes.get(curves[0].plotObjectId);
      if(sourceTable.dataFormat!=='y_replicates'||sourceTable.replicatesCount!==2
        ||sourceIds.length!==1||sourceTable.xDataSetFormat!=='y_single'||sourceTable.rowTitlesDataSet
        ||sourceMode.mode!==0||sourceMode.presentationCode!==2
        ||sourceMode.individualValues!==true||sourceMode.xyIndividualConnection!=='means'
        ||sourceMode.xyUncertaintyVisible!==false
        ||fitMode.mode!==0||fitMode.presentationCode!==2||fitMode.individualValues!==false
        ||fitMode.xyUncertaintyVisible!==false) return null;
    }
    return {sourceIndex, observed, curves, analysisId,graphType:connected?'line':'scatter'};
  }

  function planDirectDecaySourceCache(analysis, table, { index, graphId, binaryInfo }) {
    const plan = planNativeOnePhaseDecayGraph(index, graphId, binaryInfo);
    if(!plan || plan.analysisId !== analysis.uid || plan.sourceSheetId !== table.sheetUid
      || plan.recomputedPlotIds.length !== 1 || table.raw.xDataSetFormat !== 'y_single'
      || table.raw.rowTitlesDataSet || !Number.isInteger(table.raw.replicatesCount)
      || table.raw.replicatesCount < 1) return null;
    const impact = Shared.prismSourceModel.dependencyImpact(index,{analysisIds:[analysis.uid]});
    if(impact.graphIds.length !== 1 || impact.graphIds[0] !== graphId
      || impact.potentiallyStaleAnalysisIds.length !== 1) return null;
    return retainedResultCacheContract(analysis,table,index,
      'analyses/nonlinear_regression/results.schema.json',
      [['Table of results',1,'text'],['Curve',2,'y_plus_minus'],['Curve',3,'y_plus_minus']]);
  }

  // Result-only invalidation retains the native result view storage.
  // Each recipe supplies its independently qualified result topology.
  function retainedResultCacheContract(analysis, table, index, resultSchema, expected, validate = ()=>true){
    const resultTables = [...index.tablesByUid.values()].filter(item => item.originAnalysisUid === analysis.uid);
    if(resultTables.length !== expected.length || analysis.resultViews.length !== expected.length) return null;
    const retainedResultTableIds = [];
    for(const [name, viewIdx, format] of expected){
      const views = analysis.resultViews.filter(view => view.raw?.name === name && view.raw.viewIdx === viewIdx
        && view.raw.uid === view.uid && view.declaration?.uid === view.uid && view.declaration.title === name);
      const tables = resultTables.filter(item => item.sheetUid === views[0]?.raw.dataSheet);
      if(views.length !== 1 || tables.length !== 1 || tables[0].kind !== 'derived'
        || tables[0].uid === table.uid || tables[0].raw?.format !== 'view'
        || tables[0].raw.dataFormat !== format) return null;
      if(!validate(tables[0],name)) return null;
      retainedResultTableIds.push(tables[0].uid);
    }
    if(new Set(retainedResultTableIds).size !== retainedResultTableIds.length) return null;
    return {resultSchema,retainedResultTableIds,allowAbsentResultCache:true};
  }

  function ownsPrivateTextResult(analysis,result,index,columnCount){
    const ids=result.raw.dataSets||[];
    if(ids.length!==columnCount || !result.raw.rowTitlesDataSet
      || result.raw.xDataSet || result.datasetUids.length!==ids.length+1) return false;
    if(index.referenceEdges.some(edge=>edge.to===result.sheetUid
      && !analysis.resultViewUids.includes(edge.from))) return false;
    return result.datasetUids.every(uid=>{
      const dataset=index.datasetsByUid.get(uid);
      return dataset?.owners.length===1 && dataset.owners[0].tableUid===result.uid
        && dataset.references.every(ref=>ref.ownerType==='table' && ref.ownerId===result.uid);
    });
  }

  // Native witnesses qualify transitions by the original recipe and target,
  // not merely by the fact that both individual recipes can be imported.
  const TWO_SAMPLE_EDIT_TARGETS=Object.freeze({
    UNPAIRED_T_TEST:Object.freeze(['UNPAIRED_T_TEST','WELCH_T_TEST','PAIRED_T_TEST','MANN_WHITNEY_TEST']),
    WELCH_T_TEST:Object.freeze(['WELCH_T_TEST','UNPAIRED_T_TEST']),
    PAIRED_T_TEST:Object.freeze(['PAIRED_T_TEST','WELCH_T_TEST']),
    MANN_WHITNEY_TEST:Object.freeze(['MANN_WHITNEY_TEST'])
  });
  const TWO_SAMPLE_GENERATED_TITLES=Object.freeze({
    UNPAIRED_T_TEST:'Unpaired t test of ',
    WELCH_T_TEST:"Welch's t test of ",
    PAIRED_T_TEST:'Paired t test of ',
    MANN_WHITNEY_TEST:'Mann-Whitney test of '
  });
  function qualifiedTwoSampleTransition(originalDesign,design){
    return Object.hasOwn(TWO_SAMPLE_EDIT_TARGETS,originalDesign)
      && TWO_SAMPLE_EDIT_TARGETS[originalDesign].includes(design);
  }

  // Decode the ordinary statistical controls at the same semantic boundary
  // as the imported recipe. The writer owns proofs and archive operations,
  // not a second implementation of statistical selection or calibration.
  function readTwoSampleOwnerTransition(analysis,binding,payload){
    const c=payload?.config, bridge=c?.prismAnalysisBridge;
    const failure=reason=>({reason});
    const stats=c?.stats, selected=stats?.selectedColumns, order=stats?.contrastColumns;
    if(!Array.isArray(selected)||selected.length!==2||new Set(selected).size!==2
      ||selected.some(i=>!Number.isSafeInteger(i)||i<0||i>=binding.viewDatasetIds.length)
      ||!Array.isArray(order)||order.length>0&&(order.length!==2||new Set(order).size!==2
        ||order.some(i=>!selected.includes(i)))
      ||stats.selectedColumnIndexing!=='source-column-v1'||stats.selectionInitialized!==true
      ||stats.mode!=='all'||typeof stats.paired!=='boolean'||stats.runPairwise!==true||stats.runOmnibus!==false
      ||stats.alternative!=='two-sided'||stats.ciAlternative!==null||stats.ciLevel!==0.95
      ||stats.correction!=='none'||stats.outlierMode!=='none'||stats.trendTest!==false
      ||!['classic','welch'].includes(stats.pairwiseParametricVariant)
      ||stats.parametricVariant!==stats.pairwiseParametricVariant
      ||(stats.paired&&stats.pairwiseParametricVariant!=='classic')
      ||(stats.test==='nonparametric'&&(stats.paired||stats.nonParametricVariant!=='mannWhitney'||stats.pairwiseParametricVariant!=='classic'))
      ||!['parametric','nonparametric'].includes(stats.test)
      ||!['auto','exact'].includes(stats.resamplingMode)
      ||(stats.test==='parametric'&&stats.resamplingMode!=='auto')){
      return failure('The ordinary statistical controls differ from the qualified two-sample recipe.');
    }
    const columns=order.length?order.slice():selected.slice().sort((a,b)=>a-b);
    // The verified native profile has swapDirection=true; source declaration
    // order is the reverse of the ordinary signed comparison order.
    const inputDatasetUids=columns.slice().reverse().map(i=>binding.viewDatasetIds[i]);
    const design=stats.test==='nonparametric'?'MANN_WHITNEY_TEST'
      :stats.paired?'PAIRED_T_TEST':stats.pairwiseParametricVariant==='welch'?'WELCH_T_TEST':'UNPAIRED_T_TEST';
    const originalDesign=analysis.parameters.content.experimentalDesign;
    if(!qualifiedTwoSampleTransition(originalDesign,design)
      ||analysis.parameters.content.options?.swapDirection!==true){
      return failure('The original two-sample recipe has not been qualified for editing.');
    }
    const descriptor={...bridge.nativeDescriptor,sheet:{...analysis.raw,
      inputDataSets:inputDatasetUids.map(uid=>({uid})),
      isAllDataAnalyzed:inputDatasetUids.length===binding.datasetIds.length},
      inputDatasets:inputDatasetUids,parameters:{...analysis.parameters,content:{
        ...analysis.parameters.content,experimentalDesign:design}}};
    const definition=parameterOnlyDefinition({nativeDescriptor:descriptor});
    if(!definition||!validateImportedBoxInput({...definition,
      sourceColumnIndexes:inputDatasetUids.map(uid=>binding.viewDatasetIds.indexOf(uid))},payload.data,payload.exclusions)){
      return failure('The selected observations do not support the exact native statistical recipe.');
    }
    if(design==='MANN_WHITNEY_TEST'&&stats.resamplingMode==='auto'){
      const included=includedRawMatrix(payload.data,payload.exclusions);
      const groups=columns.map(i=>included.slice(1).map(row=>numericObservation(row[i])).filter(value=>value!==null));
      // Reuse the ordinary engine to confirm that its automatic choice is
      // exact for these observations; no independent statistical engine.
      if(Shared.boxStatsModel.mannWhitney(...groups,{resamplingMode:'auto'}).method!=='exact'){
        return failure('Select exact rank inference before exporting this native test.');
      }
    }
    return {request:{inputDatasetUids,design}};
  }

  // Compile the semantic edit of a witnessed two-sample recipe. Native
  // Prism, not Graphitix, owns regeneration of the materialized results.
  function planTwoSampleAnalysisTransition(analysis, table, index, document, request){
    const sheet=analysis?.raw, parameters=analysis?.parameters;
    const sourceIds=(table?.raw?.dataSets || []).map(nativeId);
    const inputIds=analysis?.inputDatasetUids || [];
    const nextIds=request?.inputDatasetUids, design=request?.design;
    const same=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>v===b[i]);
    if(index?.transport!=='prism' || document?.formatVersion!=='1-2-0'
      || sheet?.uid!==analysis?.uid || analysis.uid!==analysis.locator
      || sheet.isCalculated!==true || table?.kind!=='source'
      || table.format!=='column' || table.raw.dataFormat!=='y_single'
      || sourceIds.length<2 || sourceIds.length>26 || new Set(sourceIds).size!==sourceIds.length
      || !Array.isArray(nextIds) || nextIds.length!==2 || new Set(nextIds).size!==2
      || !nextIds.every(id=>sourceIds.includes(id))
      || parameters?.['@class']!=='AnalysisParameters' || parameters.version!=='0.0.0'
      || !qualifiedTwoSampleTransition(parameters.content?.experimentalDesign,design)
      || parameters.content.options?.swapDirection!==true
      || parameters.content.options?.pValueTailType!=='P_VALUE_TWO_TAILED'
      || parameters.content.graph?.confidenceInterval!==true) return null;
    const sourceTable={sheetId:table.sheetUid,format:table.format,dataFormat:table.raw.dataFormat,datasetIds:sourceIds};
    if(!deriveTwoSampleRecipe({sheet,parameters,sourceTable,datasetIds:inputIds,sourceSheetIds:analysis.inputSheets})) return null;
    const sourceRefs=sourceIds.map((uid,i)=>{
      const dataset=index.datasetsByUid.get(uid), title=dataset?.metadata?.title;
      return dataset?.owners.length===1 && dataset.owners[0].tableUid===table.uid
        && !dataset.owners[0].derived && typeof title==='string' && title.length
        ? {uid,title,idx:String.fromCharCode(65+i)} : null;
    });
    if(sourceRefs.some(ref=>!ref)) return null;
    const refFor=id=>sourceRefs[sourceIds.indexOf(id)];
    if(sheet.inputDataSets.some((ref,i)=>{
      const expected=refFor(inputIds[i]);
      return !expected || Object.keys(ref).length!==3
        || ref.uid!==expected.uid || ref.title!==expected.title || ref.idx!==expected.idx;
    })) return null;
    const methodChanged=design!==parameters.content.experimentalDesign;
    const hasEstimation=parameters.content.experimentalDesign!=='MANN_WHITNEY_TEST';
    const removesEstimation=hasEstimation&&design==='MANN_WHITNEY_TEST';
    const sourceOnly=request.sourceOnly===true, sourceDataChanged=request.sourceDataChanged===true;
    if(sourceDataChanged&&(sourceOnly||!hasEstimation||removesEstimation||(!methodChanged&&same(inputIds,nextIds)))) return null;
    // Source-only invalidation must retain the exact recipe and every output
    // declaration. All four qualified two-sided recipes have discriminating
    // source-cell witnesses; combined source/recipe edits retain estimation.
    if(sourceOnly ? methodChanged||!same(inputIds,nextIds)
      : !methodChanged&&same(inputIds,nextIds)) return null;
    const impact=Shared.prismSourceModel.dependencyImpact(index,{analysisIds:[analysis.uid]});
    if(!same(impact.potentiallyStaleAnalysisIds,[analysis.uid]) || impact.graphIds.length!==(hasEstimation?1:0)) return null;
    const graphId=impact.graphIds[0]||null, graph=graphId&&index.graphsByUidOrLocator.get(graphId);
    const expectedViews=[['Tabular results',0,'text']];
    if(hasEstimation) expectedViews.push(['Estimation Plot',8,'y_single']);
    const cache=retainedResultCacheContract(analysis,table,index,'analyses/two_sample_tests/results.schema.json',
      expectedViews,(result,name)=>name==='Tabular results'
        ? ownsPrivateTextResult(analysis,result,index,1)
        : result.raw.dataSets?.length===3 && !!result.raw.rowTitlesDataSet
          && !result.raw.xDataSet && result.datasetUids.length===4
          && result.datasetUids.every(uid=>{
            const dataset=index.datasetsByUid.get(uid);
            return dataset?.owners.length===1 && dataset.owners[0].tableUid===result.uid
              && dataset.references.every(ref=>(ref.ownerType==='table' && ref.ownerId===result.uid)
                || (result.raw.dataSets.includes(uid) && ref.ownerType==='graph' && ref.ownerId===graphId));
          }) && !index.referenceEdges.some(edge=>edge.to===result.sheetUid
            && !analysis.resultViewUids.includes(edge.from)));
    if(!cache || hasEstimation&&(!graph || graph.uid!==graph.locator)) return null;
    const report=index.tablesByUid.get(cache.retainedResultTableIds[0]);
    const estimation=hasEstimation?index.tablesByUid.get(cache.retainedResultTableIds[1]):null;
    const [reportView,estimationView]=expectedViews.map(([name])=>analysis.resultViews.find(view=>view.raw.name===name));
    if(reportView.raw.graphId!==-1
      || hasEstimation&&(estimationView.raw.graphId!==graph.raw.fenID
        || !same(graph.inputRefs.map(ref=>ref.uid),estimation.raw.dataSets)
        || !same(graph.raw.inputDataSets.map(nativeId),estimation.raw.dataSets))
      || sheet.currentResultSheet!==reportView.uid || sheet.preferredResultSheet!==reportView.uid) return null;
    const titles=ids=>[refFor(ids[0]).title,refFor(ids[1]).title,refFor(ids[1]).title+'\r-\r'+refFor(ids[0]).title];
    const oldTitles=titles(inputIds), nextTitles=titles(nextIds);
    const estimateDatasets=hasEstimation?estimation.raw.dataSets.map(uid=>index.datasetsByUid.get(uid).metadata):[];
    if(!estimateDatasets.every((item,i)=>item?.title===oldTitles[i])) return null;
    const nextSheet=cloneJson(sheet), nextParameters=cloneJson(parameters);
    nextSheet.inputDataSets=nextIds.map(refFor);
    nextSheet.isAllDataAnalyzed=nextIds.length===sourceIds.length;
    nextParameters.content.experimentalDesign=design;
    if(!deriveTwoSampleRecipe({sheet:nextSheet,parameters:nextParameters,sourceTable,datasetIds:nextIds,sourceSheetIds:analysis.inputSheets})) return null;
    const jsonChanges=[],obsoleteMembers=[];
    const replace=(name,before,after)=>jsonChanges.push({name,before,after});
    const prefix='analyses/'+analysis.uid+'/';
    if(methodChanged){
      const sourceTitle=index.sheetsByUid.get(table.sheetUid)?.raw?.title;
      const reportSheet=index.sheetsByUid.get(report.sheetUid)?.raw;
      const estimationSheet=index.sheetsByUid.get(estimation.sheetUid)?.raw;
      const generatedTitle=TWO_SAMPLE_GENERATED_TITLES[parameters.content.experimentalDesign]+sourceTitle;
      const newTitle=TWO_SAMPLE_GENERATED_TITLES[design]+sourceTitle;
      const estimationGraphTitles=[generatedTitle,TWO_SAMPLE_GENERATED_TITLES.UNPAIRED_T_TEST+sourceTitle]
        .map(title=>'Estimation Plot: '+title);
      if(typeof sourceTitle!=='string' || sheet.title!==generatedTitle
        || reportSheet?.title!==generatedTitle+':Tabular results'
        || estimationSheet?.title!==generatedTitle+':Estimation Plot'
        || !estimationGraphTitles.includes(graph.raw.title)
        || document.sheetAttributesMap?.[analysis.uid]?.title!==generatedTitle
        || document.sheetAttributesMap?.[graphId]?.title!==graph.raw.title
        || sheet.minRequiredVersion?.major!==9
        || Object.keys(document.sheets || {}).some(key=>!['data','graphs','analyses','info'].includes(key))
        || !document.sheets.graphs.includes(graphId) || document.sheets.graphs.length<2) return null;
      const nextDocument=cloneJson(document);
      nextSheet.title=newTitle;
      nextDocument.sheetAttributesMap[analysis.uid].title=newTitle;
      if(removesEstimation){
        nextSheet.minRequiredVersion.major=0;
        nextSheet.resultSheets=nextSheet.resultSheets.filter(ref=>ref.uid!==estimationView.uid);
        delete nextDocument.sheetAttributesMap[graphId];
        nextDocument.sheets.graphs=nextDocument.sheets.graphs.filter(uid=>uid!==graphId);
        if(nextDocument.uiSettings?.currentSheets?.graph===graphId){
          nextDocument.uiSettings.currentSheets.graph=nextDocument.sheets.graphs[0];
        }
        obsoleteMembers.push(estimationView.locator,'data/sheets/'+estimation.sheetUid+'/sheet.json',
          ...estimation.datasetUids.map(uid=>'data/sets/'+uid+'.json'),
          ...['content.json','data.csv','data.dt'].map(name=>'data/tables/'+estimation.uid+'/'+name),
          'graphs/'+graphId+'/sheet.json','graphs/'+graphId+'/data.bin');
      }else{
        // Prism retains the existing estimation graph title on a t-test
        // method change, but renames both analysis-owned result sheets.
        replace('data/sheets/'+estimation.sheetUid+'/sheet.json',estimationSheet,
          {...estimationSheet,title:newTitle+':Estimation Plot'});
      }
      replace('document.json',document,nextDocument);
      replace('data/sheets/'+report.sheetUid+'/sheet.json',reportSheet,
        {...reportSheet,title:removesEstimation?newTitle:newTitle+':Tabular results'});
    }
    if(hasEstimation&&!removesEstimation){
      estimateDatasets.forEach((metadata,i)=>{
        if(metadata.title!==nextTitles[i]) replace('data/sets/'+estimation.raw.dataSets[i]+'.json',
          metadata,{...metadata,title:nextTitles[i]});
      });
    }
    if(!sourceOnly) replace(prefix+'sheet.json',sheet,nextSheet);
    if(methodChanged) replace(prefix+'parameters.json',parameters,nextParameters);
    // #1503 qualifies repeated source-only copies with both result/parameter
    // caches absent, a three-column raw source, and the witnessed selections.
    // Other transitions and partial-cache groups remain unqualified.
    const repeatSecondIndex=({UNPAIRED_T_TEST:1,MANN_WHITNEY_TEST:1,WELCH_T_TEST:2,PAIRED_T_TEST:2})[design];
    const allowAbsentResultCache=sourceOnly&&!sourceDataChanged&&sourceIds.length===3
      &&!table.raw.xDataSet&&!table.raw.rowTitlesDataSet
      &&Number.isInteger(repeatSecondIndex)&&same(inputIds,[sourceIds[0],sourceIds[repeatSecondIndex]]);
    return {analysisId:analysis.uid,sourceTableId:table.uid,graphId,methodChanged,removesEstimation,sourceOnly,sourceDataChanged,
      allowAbsentResultCache,
      resultViewUids:nextSheet.resultSheets.map(nativeId),
      inputDatasetUids:nextIds.slice(),design,jsonChanges,obsoleteMembers,
      retainedResultTableIds:removesEstimation?[report.uid]:cache.retainedResultTableIds,
      resultSchema:cache.resultSchema,materializedCachePolicy:'retain',cacheMembers:[prefix+'results.json',prefix+'parameters.dt']};
  }

  // Qualification is deliberately narrower than the import recipe catalogue.
  // Native witnesses established that these private report layouts regenerate
  // both results and materialized tables after removing the two owned caches.
  const ONE_WAY_TRANSITION_PROFILES=Object.freeze({
    ORDINARY_ANOVA:Object.freeze({original:'DUNNET',postHoc:'dunnettTest',columns:[5,8]}),
    FRIEDMAN_TEST:Object.freeze({original:'DUNN',postHoc:'friedmanDunn',columns:[1,6]}),
    REPEATED_MEASURES_ANOVA:Object.freeze({original:'DUNNET',postHoc:'pairedDunnett',columns:[6,8]}),
    BROWN_FORSYTHE_ANOVA:Object.freeze({original:'DUNNET_T3',postHoc:'dunnettT3Reference',columns:[5,8]})
  });
  const ONE_WAY_POOLED_TARGETS=Object.freeze({
    bonferroni:'BONFERRONI_DUNN', 'holm-sidak':'HOLM_SIDAK', sidak:'BONFERRONI_SIDAK'
  });
  // Use canonical physical dataset metadata, not the current selection or
  // a mutable display label, to reconstruct reselected native declarations.
  function oneWayPhysicalSource(table,index){
    const ids=table?.raw?.dataSets;
    if(table?.kind!=='source'||table.format!=='column'||table.raw.dataFormat!=='y_single'
      ||!Array.isArray(ids)||ids.length!==4||new Set(ids).size!==ids.length) return null;
    const declarations=[];
    for(const [i,uid] of ids.entries()){
      const d=index?.datasetsByUid.get(uid);
      if(d?.owners.length!==1||d.owners[0].tableUid!==table.uid||d.owners[0].derived
        ||typeof d.metadata?.title!=='string') return null;
      declarations.push({uid,title:d.metadata.title,idx:String.fromCharCode(65+i)});
    }
    return {sheetId:table.sheetUid,format:table.format,dataFormat:table.raw.dataFormat,
      datasetIds:ids,declarations};
  }

  function oneWayTransitionRecipe(analysis,sourceTable,request){
    const sheet=analysis?.raw, parameters=analysis?.parameters;
    const ids=sourceTable?.datasetIds;
    const design=parameters?.content?.experimentalDesign;
    const profile=ONE_WAY_TRANSITION_PROFILES[design];
    const pair=parameters?.content?.postTests?.pairwiseTests;
    const current=pair?.pairwiseDesign?.controlID?.col;
    const declarations=sourceTable?.declarations,originalIds=analysis?.inputDatasetUids;
    const same=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>v===b[i]);
    if(!profile||!Array.isArray(ids)||ids.length!==4||new Set(ids).size!==4
      ||sourceTable.format!=='column'||sourceTable.dataFormat!=='y_single'
      ||!Array.isArray(originalIds)||![3,4].includes(originalIds.length)
      ||!same(ids.filter(uid=>originalIds.includes(uid)),originalIds)
      ||!Array.isArray(declarations)||declarations.length!==ids.length
      ||!Array.isArray(request?.inputDatasetUids)
      ||![3,4].includes(request.inputDatasetUids.length)
      ||!same(ids.filter(uid=>request.inputDatasetUids.includes(uid)),request.inputDatasetUids)
      ||sheet.isCalculated!==true||sheet.isAllDataAnalyzed!==(originalIds.length===ids.length)
      ||parameters?.['@class']!=='AnalysisParameters'||parameters.version!=='0.0.0'
      ||request.design!==design||(request.sourceDataChanged&&request.sourceOnly)
      ||!['CONTROL_VS_ALL','ALL_VS_ALL'].includes(pair?.pairwiseDesign?.type)
      ||pair?.multipleComparisons?.type!=='STATISTICAL'
      ||!Number.isInteger(current?.idx)||current.idx<0||current.idx>=ids.length
      ||current.uid!==ids[current.idx]||current.title!==declarations?.[current.idx]?.title
      ||!Array.isArray(sheet.inputDataSets)||sheet.inputDataSets.length!==originalIds.length
      ||!sheet.inputDataSets.every((ref,i)=>{
        const canonical=declarations[ids.indexOf(originalIds[i])];
        return canonical&&ref.uid===canonical.uid&&ref.idx===canonical.idx
          &&ref.title===canonical.title&&Object.keys(ref).length===3;
      })
      ||!deriveOneWayAnalysisRecipe({sheet,parameters,sourceTable,datasetIds:originalIds,sourceSheetIds:analysis.inputSheets})) return null;
    const target=request.comparison,selectedIds=request.inputDatasetUids;
    const inputChanged=!same(originalIds,selectedIds),originalFull=originalIds.length===ids.length;
    if(!target||!['reference','all'].includes(target.scope)
      ||!Number.isInteger(target.referenceIndex)||target.referenceIndex<0||target.referenceIndex>=ids.length
      ||(target.scope==='reference'&&!selectedIds.includes(ids[target.referenceIndex]))) return null;
    let method=null,branch='STATISTICAL';
    if((target.scope==='reference'||design==='FRIEDMAN_TEST')&&target.postHoc===profile.postHoc
      &&target.correction===(design==='FRIEDMAN_TEST'?'bonferroni':'none')) method=profile.original;
    if(design==='ORDINARY_ANOVA'){
      if(target.scope==='all'&&target.postHoc==='tukey'&&target.correction==='none') method='TUKEY';
      if(target.postHoc==='anovaPooled'&&Object.hasOwn(ONE_WAY_POOLED_TARGETS,target.correction)){
        method=ONE_WAY_POOLED_TARGETS[target.correction];
      }
      if(target.postHoc==='anovaPooled'&&['bh','by'].includes(target.correction)){
        method=target.correction==='bh'?'BENJAMINI_HOCHBERG':'BENJAMINI_YEKUTIELI';branch='FDR';
      }
      if(target.postHoc==='anovaPooled'&&target.correction==='none'){
        method='NO_CORRECTION';branch='NO_CORRECTION';
      }
    }
    if(!method) return null;
    // Original/target combinations beyond the starting reference profiles
    // are admitted only when separately qualified (#1345).
    const originalScope=pair.pairwiseDesign.type;
    const originalMethod=pair.multipleComparisons.statistical.test;
    const originalQualified=originalFull&&originalScope==='CONTROL_VS_ALL'&&originalMethod===profile.original;
    const repeatQualified=originalFull&&design==='ORDINARY_ANOVA'&&branch==='STATISTICAL'&&(
      (originalScope==='ALL_VS_ALL'&&originalMethod==='TUKEY'&&target.scope==='reference'&&method==='DUNNET')
      ||(originalScope==='ALL_VS_ALL'&&originalMethod==='BONFERRONI_SIDAK'&&target.scope==='all'&&method==='TUKEY')
      ||(originalScope==='CONTROL_VS_ALL'&&originalMethod==='BONFERRONI_DUNN'&&target.scope==='reference'&&method==='HOLM_SIDAK'));
    // Repeat subset transitions may restore all columns, exchange physical
    // inputs or change comparison scope without changing report topology.
    // Source changes additionally require a separately qualified transaction.
    const subsetRepeatQualified=!originalFull&&branch==='STATISTICAL'
      &&((originalScope==='CONTROL_VS_ALL'&&originalMethod===profile.original
        &&((target.scope==='reference'&&method===originalMethod)
          ||(selectedIds.length===3&&target.scope==='all'
            &&((design==='ORDINARY_ANOVA'&&method==='TUKEY')
              ||(design==='FRIEDMAN_TEST'&&method==='DUNN')))))
        ||(design==='ORDINARY_ANOVA'&&originalScope==='ALL_VS_ALL'
          &&originalMethod==='TUKEY'&&target.scope==='all'&&method==='TUKEY'
          &&selectedIds.length===ids.length));
    if(!originalQualified&&!repeatQualified&&!subsetRepeatQualified) return null;
    // Source-only retains the original recipe. Combined source/recipe
    // admission is the intersection of qualified comparison and source
    // transactions, with separately witnessed retained private outputs.
    const sameReferenceProcedure=target.scope==='reference'
      &&branch==='STATISTICAL'&&method===originalMethod;
    const sourceProcedureQualified=design==='ORDINARY_ANOVA'&&(
      (target.scope==='all'&&branch==='STATISTICAL'&&['TUKEY','BONFERRONI_SIDAK'].includes(method))
      ||(target.scope==='reference'&&branch==='STATISTICAL'&&['BONFERRONI_DUNN','HOLM_SIDAK','BONFERRONI_SIDAK'].includes(method))
      ||(branch==='FDR'&&method==='BENJAMINI_HOCHBERG')
      ||(target.scope==='reference'&&branch==='FDR'&&method==='BENJAMINI_YEKUTIELI')
      ||(target.scope==='all'&&branch==='NO_CORRECTION'&&method==='NO_CORRECTION'))
      ||(design==='FRIEDMAN_TEST'&&target.scope==='all'&&branch==='STATISTICAL'&&method==='DUNN');
    // The writer independently requires every changed physical dataset
    // to occur in both original and target selected inputs. Native witnesses
    // #1377 qualify full-to-three and ordinary/Friedman three-to-three edits
    // retaining the private reference comparison procedure.
    const sourceSelectionQualified=inputChanged&&selectedIds.length===3&&sameReferenceProcedure
      &&(originalQualified||(subsetRepeatQualified&&['ORDINARY_ANOVA','FRIEDMAN_TEST'].includes(design)));
    if(inputChanged&&((!originalQualified&&!subsetRepeatQualified)||request.sourceOnly
      ||(request.sourceDataChanged&&!sourceSelectionQualified))) return null;
    if(request.sourceOnly&&((!originalQualified&&!subsetRepeatQualified)||!sameReferenceProcedure
      ||inputChanged||target.referenceIndex!==current.idx)) return null;
    if(request.sourceDataChanged&&!(sourceSelectionQualified||(!inputChanged&&originalQualified
      &&(sameReferenceProcedure&&target.referenceIndex!==current.idx||sourceProcedureQualified)))) return null;
    const next=cloneJson(parameters);
    const tests=next.content.postTests.pairwiseTests;
    tests.pairwiseDesign.type=target.scope==='reference'?'CONTROL_VS_ALL':'ALL_VS_ALL';
    // The control declaration is inactive in an all-pairs analysis. Keep
    // its original UUID/title/index instead of writing a local preference.
    if(target.scope==='reference'){
      const ref=declarations[target.referenceIndex];
      tests.pairwiseDesign.controlID.col={idx:target.referenceIndex,title:ref.title,uid:ref.uid};
    }
    const multiple=tests.multipleComparisons;
    multiple.type=branch;
    // Native Save As normalizes the inactive statistical procedure to Tukey
    // when the FDR or uncorrected branch is active (qualified #1342).
    multiple.statistical.test=branch==='STATISTICAL'?method:'TUKEY';
    if(branch==='FDR') multiple.fdr.test=method;
    const nextSheet=inputChanged?{...cloneJson(sheet),isAllDataAnalyzed:selectedIds.length===ids.length,
      inputDataSets:cloneJson(declarations.filter(ref=>selectedIds.includes(ref.uid)))}:sheet;
    const settings=deriveOneWayAnalysisRecipe({sheet:nextSheet,parameters:next,sourceTable,
      datasetIds:selectedIds,sourceSheetIds:analysis.inputSheets});
    if(!settings) return null;
    const parametersChanged=JSON.stringify(next)!==JSON.stringify(parameters);
    return {sheet:nextSheet,parameters:next,settings,profile,inputChanged,parametersChanged,
      unchanged:!inputChanged&&!parametersChanged};
  }

  function readOneWayOwnerTransition(analysis,binding,payload,{table,index}={}){
    const failure=reason=>({reason});
    const c=payload?.config,stats=c?.stats,bridge=c?.prismAnalysisBridge;
    const ids=binding.viewDatasetIds;
    const sourceTable=oneWayPhysicalSource(table,index);
    const selected=stats?.selectedColumns;
    if(!Array.isArray(ids)||ids.length!==4||!Array.isArray(selected)||![3,4].includes(selected.length)
      ||!selected.every((v,i)=>Number.isInteger(v)&&v>=0&&v<ids.length&&(!i||v>selected[i-1]))||stats.selectedColumnIndexing!=='source-column-v1'
      ||stats.selectionInitialized!==true||stats.referenceIndexing!=='source-column-v1'
      ||!Array.isArray(stats.contrastColumns)||stats.contrastColumns.length
      ||!sourceTable||sourceTable.sheetId!==bridge?.nativeDescriptor?.sourceTable?.sheetId
      ||!sourceTable.datasetIds.every((id,i)=>id===ids[i])){
      return failure('Qualified one-way ANOVA edits require the original four-column raw source and ordered selected input identities.');
    }
    // Intrinsic post-hoc procedures own their multiplicity. The ordinary
    // Box control retains its dormant correction preference for switching
    // back to pooled tests; use the shared effective inference contract.
    const count=stats.mode==='reference'?selected.length-1:selected.length*(selected.length-1)/2;
    const intrinsic=Shared.boxStatsModel?.resolvePostHocInferenceMethod?.(stats.postHoc,'none',count);
    if(typeof intrinsic!=='string') return failure('The shared comparison inference contract is unavailable.');
    const correction=intrinsic==='none'?stats.correction:'none';
    const request={inputDatasetUids:selected.map(i=>ids[i]),design:analysis.parameters.content.experimentalDesign,
      comparison:{scope:stats.mode,referenceIndex:stats.referenceIndex,postHoc:stats.postHoc,correction}};
    const planned=oneWayTransitionRecipe(analysis,sourceTable,request);
    if(!planned) return failure('This native one-way comparison procedure or reference change is not qualified.');
    // Check ordinary scientific controls against the same executable decoder
    // that authorizes imports, rather than inventing a second statistics model.
    const expected=planned.settings;
    const fields=['Test','Paired','Mode','RunOmnibus','RunPairwise','TrendTest','CiAlternative',
      'OmnibusParametricVariant','PairwiseParametricVariant','NonParametricVariant','PostHoc',
      'Correction','CorrectionExplicit','OutlierMode','Alternative','CiLevel','ResamplingMode','SphericityCorrection'];
    if(fields.some(field=>Object.hasOwn(expected,'stats'+field)
      &&(field==='Correction'?correction:stats[field[0].toLowerCase()+field.slice(1)])!==expected['stats'+field])){
      return failure('Ordinary one-way statistical controls differ from the qualified native recipe.');
    }
    const definition=parameterOnlyDefinition({nativeDescriptor:{...bridge.nativeDescriptor,
      sheet:planned.sheet,parameters:planned.parameters,inputDatasets:request.inputDatasetUids}});
    if(!definition||!validateImportedBoxInput({...definition,sourceColumnIndexes:selected,
      settings:{...definition.settings,...(stats.mode==='reference'?{statsRef:stats.referenceIndex}:{})}},
      payload.data,payload.exclusions)) return failure('The selected observations do not support this exact native one-way recipe.');
    return {request,unchanged:planned.unchanged};
  }

  function planOneWayAnalysisTransition(analysis,table,index,document,request){
    const sheet=analysis?.raw,sourceTable=oneWayPhysicalSource(table,index);
    if(index?.transport!=='prism'||document?.formatVersion!=='1-2-0'
      ||sheet?.uid!==analysis.uid||analysis.uid!==analysis.locator||!sourceTable
      ||analysis.inputSheets.length!==1||analysis.inputSheets[0]!==table.sheetUid) return null;
    const planned=oneWayTransitionRecipe(analysis,sourceTable,request);
    const sourceOnly=request.sourceOnly===true,sourceDataChanged=request.sourceDataChanged===true;
    if(!planned||planned.unchanged!==sourceOnly) return null;
    const impact=Shared.prismSourceModel.dependencyImpact(index,{analysisIds:[analysis.uid]});
    if(impact.potentiallyStaleAnalysisIds.length!==1||impact.potentiallyStaleAnalysisIds[0]!==analysis.uid
      ||impact.graphIds.length!==0||analysis.resultViews.some(view=>view.raw.graphId!==-1)) return null;
    const cache=retainedResultCacheContract(analysis,table,index,'analyses/one_way_anova/results.schema.json',
      [['ANOVA results',0,'text'],['Multiple comparisons',1,'text']],
      (result,name)=>ownsPrivateTextResult(analysis,result,index,planned.profile.columns[name==='ANOVA results'?0:1]));
    if(!cache) return null;
    const prefix='analyses/'+analysis.uid+'/';
    const jsonChanges=[];
    if(planned.inputChanged) jsonChanges.push({name:prefix+'sheet.json',before:sheet,after:planned.sheet});
    if(planned.parametersChanged) jsonChanges.push({name:prefix+'parameters.json',before:analysis.parameters,after:planned.parameters});
    // The four native repeat witnesses retain private reports but regenerate
    // their internal table/dataset identities. Restrict reuse to their exact
    // source selection and reference; the closure checks above still apply.
    const firstReference=['ORDINARY_ANOVA','FRIEDMAN_TEST'].includes(request.design);
    const repeatIndexes=firstReference?[0,1,3]:[1,2,3];
    const allowAbsentResultCache=sourceOnly&&!sourceDataChanged
      &&(firstReference||['REPEATED_MEASURES_ANOVA','BROWN_FORSYTHE_ANOVA'].includes(request.design))
      &&request.comparison.scope==='reference'&&request.comparison.referenceIndex===repeatIndexes[0]
      &&request.inputDatasetUids.length===repeatIndexes.length
      &&repeatIndexes.every((column,index)=>sourceTable.datasetIds[column]===request.inputDatasetUids[index]);
    return {analysisId:analysis.uid,sourceTableId:table.uid,graphId:null,methodChanged:false,removesEstimation:false,
      sourceOnly,sourceDataChanged,parameterOnly:!sourceOnly&&!planned.inputChanged,
      allowAbsentResultCache,
      resultViewUids:analysis.resultViewUids.slice(),inputDatasetUids:request.inputDatasetUids.slice(),design:request.design,
      jsonChanges,obsoleteMembers:[],
      retainedResultTableIds:cache.retainedResultTableIds,resultSchema:cache.resultSchema,
      materializedCachePolicy:'retain',cacheMembers:[prefix+'results.json',prefix+'parameters.dt']};
  }

  function readAnalysisOwnerTransition(analysis,binding,payload,sourceContext){
    if(analysis?.analysisClass==='ONE_WAY_ANOVA') return readOneWayOwnerTransition(analysis,binding,payload,sourceContext);
    if(analysis?.analysisClass==='T_TESTS_AND_NONPARAMETRIC') return readTwoSampleOwnerTransition(analysis,binding,payload);
    return {reason:'Edited native analysis class is not qualified.'};
  }

  function planAnalysisOwnerTransition(analysis,table,index,document,request){
    if(analysis?.analysisClass==='FREQUENCY_DISTRIBUTION') return planFrequencyAnalysisTransition(analysis,table,index,document,request);
    if(analysis?.analysisClass==='ONE_WAY_ANOVA') return planOneWayAnalysisTransition(analysis,table,index,document,request);
    if(analysis?.analysisClass==='T_TESTS_AND_NONPARAMETRIC') return planTwoSampleAnalysisTransition(analysis,table,index,document,request);
    return null;
  }

  function planPrivateAnovaResultCache(analysis, table, {index,graphId,document} = {}){
    // Prism regenerates private text-table identities during recalculation.
    // Require the verified four-group ordinary Dunnett report topology and
    // ensure no other native graph or analysis consumes those identities.
    if(!index || !graphId || table.raw.dataSets.length!==4 || !document?.sheets
      || Object.keys(document.sheets).some(key=>!['data','graphs','analyses','info'].includes(key))) return null;
    const graph=index.graphsByUidOrLocator.get(graphId);
    if(!graph || graph.uid!==graph.locator || !graph.inputRefs?.length
      || graph.inputRefs.some(ref=>!table.raw.dataSets.includes(ref.uid))) return null;
    const reportIsPrivate=(result,name)=>ownsPrivateTextResult(analysis,result,index,name==='ANOVA results'?5:8);
    return retainedResultCacheContract(analysis,table,index,'analyses/one_way_anova/results.schema.json',
      [['ANOVA results',0,'text'],['Multiple comparisons',1,'text']],reportIsPrivate);
  }

  function ownsCalculatedSourceCache(analysis, table){
    return !(analysis?.raw?.isCalculated !== true || analysis.raw.isAllDataAnalyzed !== true
      || analysis.parameters?.['@class'] !== 'AnalysisParameters' || analysis.parameters.version !== '0.0.0'
      || table?.kind !== 'source'
      || analysis.inputSheets.length !== 1 || analysis.inputSheets[0] !== table.sheetUid
      || !Array.isArray(table.raw.dataSets)
      || table.raw.dataSets.length !== analysis.inputDatasetUids.length
      || !table.raw.dataSets.every(id => analysis.inputDatasetUids.includes(id)));
  }

  // Resolve the original source, both plot identities and the complete
  // analysis dependency closure once. Source edits and recipe edits must
  // consume the same native observed/derived ownership evidence.
  function resolveNativeOlsCacheOwner(analysis, table, {index, graphId, binaryInfo},purpose='source'){
    if(!['source','prediction','curve-confidence'].includes(purpose)) return null;
    if(!index || !ownsCalculatedSourceCache(analysis, table)
      || analysis.analysisClass !== 'SIMPLE_LINEAR_REGRESSION'
      || table.raw?.format !== 'xy' || !['y_single','y_replicates'].includes(table.raw.dataFormat)
      || table.raw.xDataSetFormat !== 'y_single' || !table.raw.xDataSet
      || table.raw.dataSets.length !== 1
      || (table.raw.dataFormat==='y_replicates' && (table.raw.rowTitlesDataSet
        || !Number.isInteger(table.raw.replicatesCount) || table.raw.replicatesCount < 2))) return null;
    const recipe = decodeNativeLinearOptions(analysis.parameters, table.raw.dataFormat);
    if(!recipe || (purpose!=='prediction'&&recipe.deferredNativeOutputs.includes('linear-interpolation-report'))) return null;
    const sourceModel = Shared.prismSourceModel;
    const graph = index.graphsByUidOrLocator.get(String(graphId));
    if(!graph || graph.uid !== graph.locator) return null;
    const lineage = sourceModel.resolveGraphLineage(index, graphId);
    const plots = sourceModel.resolveGraphPlotOccurrences(index, graphId, binaryInfo);
    const witness = resolveNativeOlsPlotWitness({
      sourceStatus:lineage.status, sourceTableOwners:lineage.sourceTableOwners,
      analysisUids:lineage.analysisUids, plotBindingStatus:plots.status,
      nativeFamily:binaryInfo?.graphFamilyEvidence?.family, plots:plots.occurrences
    }, (graph.raw.inputDataSets || []).map(nativeId), table.raw, binaryInfo);
    // Connected observed/derived Line uses the same ownership closure. The
    // recipe-specific source and confidence planners constrain regeneration;
    // prediction transitions retain the disconnected profile.
    if(!witness || (witness.graphType!=='scatter' && !(purpose!=='prediction'&&witness.graphType==='line'))
      || witness.analysisId !== analysis.uid
      || witness.observed[0].datasetUid !== analysis.inputDatasetUids[0]) return null;
    const impact = sourceModel.dependencyImpact(index,{analysisIds:[analysis.uid]});
    if(impact.graphIds.length !== 1 || impact.graphIds[0] !== graphId
      || impact.potentiallyStaleAnalysisIds.length !== 1
      || impact.potentiallyStaleAnalysisIds[0] !== analysis.uid) return null;
    return {recipe, witness, graph};
  }

  // Resolve result roles using the same view/table identity join as the
  // other native analysis families. Format is a recipe-specific constraint,
  // never inferred from the number of columns or from cached results.
  function resolveNativeOlsResultCache(analysis, table, index, witness, curveFormat,{privateReport=false}={}){
    const cache=retainedResultCacheContract(analysis,table,index,
      'analyses/simple_linear_regression/results.schema.json',
      [['Tabular results',0,'text'],['Line',1,curveFormat]],(result,name)=>{
        const ids=result.raw.dataSets;
        if(ids?.length!==1||!analysis.resultDatasetUids.includes(ids[0])) return false;
        return name==='Line'
          ? ids[0]===witness.curves[0].datasetUid&&!!result.raw.xDataSet
            &&result.raw.xDataSetFormat==='series'&&!result.raw.rowTitlesDataSet
          : privateReport?ownsPrivateTextResult(analysis,result,index,1)
            : !!result.raw.rowTitlesDataSet&&!result.raw.xDataSet;
      });
    return cache&&{resultTableIds:cache.retainedResultTableIds,resultSchema:cache.resultSchema};
  }

  function verifiesNativeOlsFittedLattice(index,topology,witness,range,minX,maxX){
    const derived=topology.resultTableIds.map(id=>index.tablesByUid.get(id))
      .find(result=>result?.raw?.dataSets?.[0]===witness.curves[0].datasetUid);
    const x=index.datasetsByUid.get(derived?.raw?.xDataSet)?.metadata;
    const lattice=x?.replicates?.[0];
    if(x?.format!=='series'||!Array.isArray(x.replicates)||x.replicates.length!==1
      ||!Number.isFinite(lattice?.startValue)||!Number.isFinite(lattice.interval)||lattice.interval<=0) return false;
    const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-10*Math.max(1,Math.abs(a),Math.abs(b));
    return minX<maxX&&near(minX,range.minX.value)&&near(maxX,range.maxX.value)
      &&near(minX,lattice.startValue)&&near(maxX,lattice.startValue+100*lattice.interval);
  }

  // Import-only presentation proof for the certified replicate confidence
  // profile. Native X metadata establishes support; the ordinary estimator
  // computes the curve and intervals from source data, not cached results.
  function planNativeOlsDisplaySupport(index,witness,sourceTableId,options){
    if(index?.transport!=='prism'||!witness) return null;
    const analysis=index.analysesByUid.get(witness.analysisId);
    const table=index.tablesByUid.get(sourceTableId);
    if(!analysis||!table||table.raw.dataFormat!=='y_replicates'||table.raw.replicatesCount!==2
      ||table.raw.dataSets.length!==1||table.sheetUid!==options.sourceBinding.dataSheetId) return null;
    const recipe=decodeNativeLinearOptions(analysis.parameters,table.raw.dataFormat);
    if(!recipe||recipe.observationUnit!=='individual'||recipe.controls.showCI!==true
      ||![90,95].includes(recipe.controls.curveConfidenceLevel)||recipe.deferredNativeOutputs.length) return null;
    const topology=resolveNativeOlsResultCache(analysis,table,index,witness,'y_plus_minus');
    if(!topology) return null;
    const bound=resolveNativeXYOwnerObservations(witness.bridges[0],{...options,includeRowUnits:false});
    if(!bound||bound.datasetIds.length!==1||bound.points.length<3) return null;
    let minX=Infinity,maxX=-Infinity;
    for(const point of bound.points){minX=Math.min(minX,point.x);maxX=Math.max(maxX,point.x);}
    const range=analysis.parameters.content.graph.regressionLineRange;
    // Four reopened 90/95 witnesses establish a 101-point lattice across
    // observed support. Other lattices and manual/mixed bounds remain gated.
    return verifiesNativeOlsFittedLattice(index,topology,witness,range,minX,maxX)?{mode:'fitted'}:null;
  }

  // Shared mixed observed/generated OLS parameter transaction.
  function nativeOlsParameterTransition(analysis,table,graphId,after,resultTableIds,resultSchema,
    parameterCachePolicy='remove-owned-binary-parameters'){
    const prefix='analyses/'+analysis.uid+'/';
    return {analysisId:analysis.uid,sourceTableId:table.uid,graphId:null,olsGraphId:graphId,
      parameterOnly:true,sourceOnly:false,sourceDataChanged:false,methodChanged:false,removesEstimation:false,
      resultViewUids:analysis.resultViewUids.slice(),inputDatasetUids:analysis.inputDatasetUids.slice(),
      olsParameters:after,
      jsonChanges:[{name:prefix+'parameters.json',before:analysis.parameters,after}],obsoleteMembers:[],
      retainedResultTableIds:resultTableIds,resultSchema,materializedCachePolicy:'remove',parameterCachePolicy,
      cacheMembers:[prefix+'results.json',
        ...(parameterCachePolicy==='remove-owned-binary-parameters'?[prefix+'parameters.dt']:[]),
        ...resultTableIds.flatMap(id=>['content.json','data.csv','data.dt'].map(member=>'data/tables/'+id+'/'+member))]};
  }

  // A bounded parameter-only transition keeps all declared result views
  function planNativeLinearPredictionCacheTransition(analysis,table,context,parameterEdit){
    const {index,graphId}=context;
    const owner=resolveNativeOlsCacheOwner(analysis,table,context,'prediction');
    if(!owner||index.transport!=='prism'||table.raw.dataFormat!=='y_single'
      ||!table.raw.rowTitlesDataSet||owner.recipe.controls.showCI||owner.recipe.controls.showPI
      ||parameterEdit?.analysisId!==analysis.uid||parameterEdit.changed!==true) return null;
    const before=analysis.parameters,after=parameterEdit.parameters;
    const target=decodeNativeLinearOptions(after,table.raw.dataFormat);
    const originCalc=before.content.calc,targetCalc=after?.content?.calc;
    if(!target||targetCalc.interpolation!==originCalc.interpolation
      ||!target.deferredNativeOutputs.length||!owner.recipe.deferredNativeOutputs.length) return null;
    const withoutTargets=parameters=>{
      const copy=cloneJson(parameters);
      delete copy.content.calc.xCI;delete copy.content.calc.yCI;
      return copy;
    };
    if(JSON.stringify(withoutTargets(before))!==JSON.stringify(withoutTargets(after))
      ||JSON.stringify(before)===JSON.stringify(after)) return null;
    const expected=[['Tabular results',0,'text'],['Line',1,'y_single']];
    if(originCalc.interpolation) expected.push(['Interpolated Y values',3,'y_single'],['Interpolated X values',4,'y_single']);
    const privateTable=result=>!index.referenceEdges.some(edge=>edge.to===result.sheetUid
      &&!analysis.resultViewUids.includes(edge.from))
      &&result.datasetUids.every(uid=>{
        const dataset=index.datasetsByUid.get(uid);
        return dataset?.owners.length===1&&dataset.owners[0].tableUid===result.uid
          &&dataset.references.every(ref=>ref.ownerType==='table'&&ref.ownerId===result.uid);
      });
    const cache=retainedResultCacheContract(analysis,table,index,
      'analyses/simple_linear_regression/results.schema.json',expected,(result,name)=>{
        const ids=result.raw.dataSets;
        if(ids?.length!==1||!analysis.resultDatasetUids.includes(ids[0])) return false;
        if(name==='Line') return ids[0]===owner.witness.curves[0].datasetUid&&!!result.raw.xDataSet
          &&result.raw.xDataSetFormat==='series'&&!result.raw.rowTitlesDataSet;
        if(!privateTable(result)||!result.raw.rowTitlesDataSet) return false;
        if(name==='Tabular results') return !result.raw.xDataSet;
        const view=analysis.resultViews.find(item=>item.raw.name===name);
        return view?.raw.graphId===-1&&view.raw.isInternal===false&&view.raw.isVisible===true
          &&!!result.raw.xDataSet&&result.raw.xDataSetFormat==='y_single'&&result.datasetUids.length===3;
      });
    return cache?nativeOlsParameterTransition(analysis,table,graphId,after,
      cache.retainedResultTableIds,cache.resultSchema):null;
  }

  // 90 <-> 95 percent band-only witnesses (#1841/#1843): both
  // regenerated archives have a complete materialized result group but
  // no binary parameter cache. This is a separate qualified profile,
  // never a general permission to omit a partially invalidated cache.
  function planNativeOlsCurveConfidenceCacheTransition(analysis,table,context,parameterEdit){
    const {index,graphId}=context;
    const owner=resolveNativeOlsCacheOwner(analysis,table,context,'curve-confidence');
    if(!owner||index.transport!=='prism'||context.parameterCachePresent!==false
      ||table.raw.dataFormat!=='y_replicates'||table.raw.replicatesCount!==2
      ||owner.recipe.observationUnit!=='individual'
      ||owner.recipe.deferredNativeOutputs.length||owner.recipe.controls.showCI!==true
      ||parameterEdit?.analysisId!==analysis.uid||parameterEdit.changed!==true) return null;
    const before=analysis.parameters,after=parameterEdit.parameters;
    const origin=before.content.graph.regressionLineBands,target=after?.content?.graph?.regressionLineBands;
    if(target?.type!=='CONFIDENCE'||![90,95].includes(target.level)||target.level===origin.level) return null;
    const expected=cloneJson(before);
    expected.content.graph.regressionLineBands.level=target.level;
    if(JSON.stringify(expected)!==JSON.stringify(after)
      ||!decodeNativeLinearOptions(after,table.raw.dataFormat)) return null;
    const cache=resolveNativeOlsResultCache(analysis,table,index,owner.witness,'y_plus_minus',{privateReport:true});
    return cache?nativeOlsParameterTransition(analysis,table,graphId,after,cache.resultTableIds,cache.resultSchema,
      'require-absent-binary-parameters'):null;
  }

  function planNativeOlsSourceCache(analysis, table, context){
    const owner=resolveNativeOlsCacheOwner(analysis,table,context);
    if(!owner) return null;
    if(owner.witness.graphType==='line'){
      // Independent native 90% and 95% references establish regeneration
      // from complete two-replicate Y edits on unchanged fitted X support.
      // Do not admit missing/structural edits, other bands, partial/absent
      // result caches, or changes to binary parameter ownership.
      const {index,document,parameterCachePresent,beforeRows,afterRows}=context;
      const {controls,observationUnit,deferredNativeOutputs}=owner.recipe;
      if(index.transport!=='prism'||document?.formatVersion!=='1-2-0'||parameterCachePresent!==false
        ||observationUnit!=='individual'||controls.showCI!==true||controls.showPI
        ||![90,95].includes(controls.curveConfidenceLevel)||deferredNativeOutputs.length
        ||!Array.isArray(beforeRows)||!Array.isArray(afterRows)||beforeRows.length<3
        ||beforeRows.length!==afterRows.length) return null;
      const complete=row=>Array.isArray(row)&&row.length===3&&row.every(cell=>Number.isFinite(numericObservation(cell)));
      if(!beforeRows.every(complete)||!afterRows.every(complete)
        ||beforeRows.some((row,i)=>numericObservation(row[0])!==numericObservation(afterRows[i][0]))) return null;
      const cache=resolveNativeOlsResultCache(analysis,table,index,owner.witness,'y_plus_minus',{privateReport:true});
      if(!cache) return null;
      let minX=Infinity,maxX=-Infinity;
      for(const row of beforeRows){const x=numericObservation(row[0]);minX=Math.min(minX,x);maxX=Math.max(maxX,x);}
      if(!verifiesNativeOlsFittedLattice(index,cache,owner.witness,
        analysis.parameters.content.graph.regressionLineRange,minX,maxX)) return null;
      return {...cache,connectedConfidenceLevel:controls.curveConfidenceLevel};
    }
    if(owner.recipe.controls.showCI||owner.recipe.controls.showPI) return null;
    const cache=resolveNativeOlsResultCache(analysis,table,context.index,owner.witness,'y_single');
    return cache&&{...cache,allowLegacyStub:true,allowAbsent:true};
  }

  // The declared graph and native automatic-count analysis share one
  // physical Column source. The two native result views have independent
  // owned storage and no downstream analysis/graph consumers except the
  // verified frequency graph. Undeclared archive objects are not owners.
  function frequencyCenterOnLattice(value,domain){
    const {width,firstCenter,lastCenter}=domain;
    return value===null||(Number.isFinite(value)&&value>=firstCenter&&value<=lastCenter
      &&Math.abs((value-firstCenter)/width-Math.round((value-firstCenter)/width))<=1e-9);
  }

  function nativeFrequencyLattice(parameters,settings){
    const c=parameters.content.calc;
    const width=settings.binningMode==='width'?settings.manualBinWidth:c.binWidth.autoValue;
    const domain={width,firstCenter:c.binCenterFirst.autoValue,lastCenter:c.binCenterLast.autoValue};
    if(!(domain.width>0)||!(domain.lastCenter>domain.firstCenter)||c.binWidth.value!==domain.width
      ||!frequencyCenterOnLattice(domain.lastCenter,domain)
      ||(c.binCenterFirst.isAuto&&c.binCenterFirst.value!==domain.firstCenter)
      ||(c.binCenterLast.isAuto&&c.binCenterLast.value!==domain.lastCenter)
      ||[settings.firstCenter,settings.lastCenter].some(value=>!frequencyCenterOnLattice(value,domain))) return null;
    return domain;
  }

  function planNativeFrequencyRecipeCache(index, graphId) {
    const plan = planNativeFrequencyGraph(index,graphId);
    // All admitted recipe modes share the same native result ownership.
    // The origin/target numerical lattice is checked separately.
    if(!plan) return null;
    const sourceModel = Shared.prismSourceModel;
    const analysis = index.analysesByUid.get(plan.analysisId);
    const table = index.tablesByUid.get(plan.sourceTableUid);
    const nativeLattice=nativeFrequencyLattice(analysis.parameters,plan.frequencySettings);
    if(!nativeLattice||!ownsCalculatedSourceCache(analysis,table) || analysis.uid !== analysis.locator
      || table.raw.rowTitlesDataSet || table.raw.xDataSet
      || table.raw.dataSets.length !== 1) return null;
    const impact = sourceModel.dependencyImpact(index,{datasetIds:plan.sourceDatasetIds,analysisIds:[analysis.uid]});
    const resultImpact = sourceModel.dependencyImpact(index,{analysisIds:[analysis.uid]});
    if(impact.potentiallyStaleAnalysisIds.length !== 1 || impact.potentiallyStaleAnalysisIds[0] !== analysis.uid
      || resultImpact.potentiallyStaleAnalysisIds.length !== 1 || resultImpact.graphIds.length !== 1
      || resultImpact.graphIds[0] !== graphId || !impact.graphIds.includes(graphId)) return null;
    for(const id of impact.graphIds){
      const graph = index.graphsByUidOrLocator.get(id);
      const lineage = sourceModel.resolveGraphLineage(index,id);
      if(!graph || graph.uid !== graph.locator || lineage.sourceTableOwners.length !== 1
        || lineage.sourceTableOwners[0] !== table.uid || (id !== graphId
          && (lineage.status !== 'source' || lineage.analysisUids.length !== 0
            || graph.inputRefs.length !== 1 || graph.inputRefs[0].uid !== plan.sourceDatasetIds[0]))) return null;
    }
    const contract = retainedResultCacheContract(analysis,table,index,
      'analyses/frequency_distribution/results.schema.json',
      [['Frequency distribution',0,'y_single'],['Descriptive statistics',1,'text']],
      (result,name)=>{
        const ids = result.raw.dataSets;
        const roles = result.datasetUids;
        if(!Array.isArray(ids)||ids.length !== 1 || !analysis.resultDatasetUids.includes(ids[0])
          || !result.raw.rowTitlesDataSet || new Set(roles).size !== roles.length
          || roles.some(uid=>{
            const owners = index.datasetsByUid.get(uid)?.owners || [];
            return owners.length !== 1 || owners[0].tableUid !== result.uid || !owners[0].derived;
          })) return false;
        return name === 'Frequency distribution'
          ? ids[0] === plan.resultDatasetId && !!result.raw.xDataSet && result.raw.xDataSetFormat === 'y_single'
            && roles.length === 3
          : ids[0] !== plan.resultDatasetId && !result.raw.xDataSet && roles.length === 2;
      });
    if(!contract) return null;
    // Both strategies were qualified natively; use the existing complete
    // materialized-cache contract so an absent cache is unambiguous.
    return {...plan,nativeLattice,nativeAutoWidth:analysis.parameters.content.calc.binWidth.autoValue,
      resultSchema:contract.resultSchema,resultTableIds:contract.retainedResultTableIds,
      allowAbsent:true,affectedGraphIds:impact.graphIds};
  }

  function planNativeFrequencySourceCache(index,graphId){
    const plan=planNativeFrequencyRecipeCache(index,graphId);
    // All supported recipe modes have the same qualified source-only
    // invalidation strategy. Actual CSV domain and owner proofs are still
    // required by the writer; no range-changing edit is authorized here.
    return plan;
  }

  // Reuse the complete native frequency source/result topology. Only
  // count/relative automatic-width and count custom/exact recipes on
  // verified native bin lattices are eligible. Off-grid centers stay gated.
  function planFrequencyAnalysisTransition(analysis,table,index,document,request){
    if(index?.transport!=='prism'||document?.formatVersion!=='1-2-0'
      ||request?.sourceOnly) return null;
    const plan=planNativeFrequencyRecipeCache(index,request?.graphId);
    if(!plan||analysis?.uid!==plan.analysisId||table?.uid!==plan.sourceTableUid) return null;
    const target=Shared.histFrequencyModel?.effectiveFrequencyRecipe(request.frequencySettings);
    const origin=plan.frequencySettings;
    if(!target||Object.keys(origin).every(key=>Object.is(origin[key],target[key]))) return null;
    // Both source-only and recipe writes require the independently
    // calculated source domain to match the retained native lattice.
    const model=Shared.histFrequencyModel,domain=request.domain;
    if(!domain||domain.width!==analysis.parameters.content.calc.binWidth.autoValue) return null;
    const originLattice=model.describeFrequencyLattice(domain,origin.manualBinWidth??domain.width);
    const targetLattice=model.describeFrequencyLattice(domain,target.manualBinWidth??domain.width);
    if(!model.matchesAutoFrequencyDomain(originLattice,plan.nativeLattice)||!targetLattice
      ||[target.firstCenter,target.lastCenter].some(value=>!frequencyCenterOnLattice(value,targetLattice))) return null;
    const parameters=JSON.parse(JSON.stringify(analysis.parameters));
    const calc=parameters.content.calc;
    calc.distributionType=target.createMode==='cumulative'?'CUMULATIVE_FREQUENCY':'FREQUENCY';
    calc.tabulate={count:'VALUE_COUNT',fraction:'RELATIVE_FRACTIONS',percent:'RELATIVE_PERCENTAGES'}[target.tabulateMode];
    calc.binWidth.type={auto:'AUTO_BINS',width:'CUSTOM_BINS',exact:'NO_BINS'}[target.binningMode];
    calc.binWidth.value=targetLattice.width;
    for(const [key,auto,value,autoValue] of [['binCenterFirst',target.firstCenterAuto,target.firstCenter,targetLattice.firstCenter],
      ['binCenterLast',target.lastCenterAuto,target.lastCenter,targetLattice.lastCenter]]){
      calc[key].autoValue=autoValue;
      calc[key].isAuto=auto;
      calc[key].value=auto?autoValue:value;
    }
    const decoded=decodeNativeFrequencySettings(parameters);
    if(!decoded||Object.keys(target).some(key=>!Object.is(decoded[key],target[key]))) return null;
    const prefix='analyses/'+analysis.uid+'/';
    return {analysisId:analysis.uid,sourceTableId:table.uid,graphId:null,frequencyGraphId:plan.graphId,
      frequencySettings:target,sourceOnly:false,sourceDataChanged:request.sourceDataChanged===true,parameterOnly:true,
      resultViewUids:analysis.resultViewUids.slice(),inputDatasetUids:analysis.inputDatasetUids.slice(),
      jsonChanges:[{name:prefix+'parameters.json',before:analysis.parameters,after:parameters}],
      obsoleteMembers:[],retainedResultTableIds:plan.resultTableIds,resultSchema:plan.resultSchema,
      // Native ordinary reopen of repeated parameter and combined edits
      // from fully invalidated copies is qualified (#1463). Partial groups
      // remain unqualified; the ZIP writer independently checks membership.
      materializedCachePolicy:'remove',allowAbsentResultCache:true,
      cacheMembers:[prefix+'results.json',prefix+'parameters.dt',...plan.resultTableIds.flatMap(id=>
        ['content.json','data.csv','data.dt'].map(member=>'data/tables/'+id+'/'+member))]};
  }

  // Native Prism 10 reference #1162: the ordinary three-column mean/SD/SEM
  // profile has one private result view. Both invalidation strategies produce
  // the exact independently recalculated result; use the existing result-only
  // contract, retaining the validated text table and every other member.
  function planPrivateColumnStatisticsResultCache(analysis,table,{index,graphId,document} = {}){
    if(!index || !graphId || document?.formatVersion !== '1-2-0'
      || table.raw.format !== 'column' || table.raw.dataFormat !== 'y_single'
      || table.raw.dataSets.length !== 3 || table.raw.xDataSet || !table.raw.rowTitlesDataSet) return null;
    const graph=index.graphsByUidOrLocator.get(graphId);
    const lineage=Shared.prismSourceModel.resolveGraphLineage(index,graphId);
    const impact=Shared.prismSourceModel.dependencyImpact(index,{analysisIds:[analysis.uid]});
    if(!graph || graph.uid !== graph.locator || lineage.status !== 'source'
      || lineage.sourceTableOwners.length !== 1 || lineage.sourceTableOwners[0] !== table.uid
      || lineage.analysisUids.length || graph.inputRefs.length !== 3
      || new Set(graph.inputRefs.map(ref=>ref.uid)).size !== 3
      || graph.inputRefs.some(ref=>!table.raw.dataSets.includes(ref.uid))
      || impact.potentiallyStaleAnalysisIds.length !== 1 || impact.potentiallyStaleAnalysisIds[0] !== analysis.uid
      || impact.graphIds.length || analysis.resultViews.length !== 1
      || analysis.resultViews[0].raw.graphId !== -1) return null;
    const recipe=deriveColumnStatisticsRecipe({sheet:analysis.raw,parameters:analysis.parameters,
      sourceTable:{sheetId:table.sheetUid,format:table.raw.format,dataFormat:table.raw.dataFormat,datasetIds:table.raw.dataSets},
      datasetIds:analysis.inputDatasetUids,sourceSheetIds:analysis.inputSheets});
    if(!recipe || !recipe.datasetIds.every((id,i)=>id===table.raw.dataSets[i])) return null;
    const contract=retainedResultCacheContract(analysis,table,index,'analyses/column_statistics/results.schema.json',
      [['Column statistics',0,'text']],result=>ownsPrivateTextResult(analysis,result,index,3));
    return contract ? {...contract,columnStatisticsRecipe:recipe} : null;
  }

  // #1469: three-group KM, existing event/censor cells and time edits
  // inside the retained observed domain. Result-only invalidation
  // regenerates all four materialized views on normal native open.
  function planSurvivalSourceCache(analysis,table,{index,graphId,document,binaryInfo}={}){
    const raw=table?.raw;
    if(document?.formatVersion!=='1-2-0'||!index||!graphId||!binaryInfo
      ||raw?.format!=='survival'||raw.dataFormat!=='y_single'
      ||raw.xDataSetFormat!=='y_single'||!raw.xDataSet||!raw.rowTitlesDataSet
      ||raw.dataSets?.length!==3||analysis.uid!==analysis.locator) return null;
    const plan=planNativeSurvivalGraph(index,graphId,table.uid,binaryInfo);
    const c=analysis.parameters.content;
    const expectedCalc={twoGroupsLogrankTest:true,twoGroupsGehanBreslowWilcoxonTest:true,
      logrankTest:true,logrankTestForTrend:true,gehanBreslowWilcoxonTest:true,
      logrankTestMethod:'RECOMMENDED',logrankTestForTrendMethod:'RECOMMENDED',
      tabulate:'EVENT',probabilityAs:'PERCENTAGE',ciMethod:'ASYMMETRICAL'};
    if(!plan||plan.analysisId!==analysis.uid||plan.sourceSheetId!==table.sheetUid
      ||Object.keys(c.calc||{}).length!==Object.keys(expectedCalc).length
      ||Object.entries(expectedCalc).some(([key,value])=>c.calc[key]!==value)
      ||c.graph?.showCensoredSubjects!==true||c.graph.errorBars!=='NONE'
      ||Object.keys(c.graph).length!==2||c.postTests!=null) return null;
    const physicalIds=[raw.rowTitlesDataSet,raw.xDataSet,...raw.dataSets];
    if(new Set(physicalIds).size!==5||physicalIds.some(uid=>{
      const owners=index.datasetsByUid.get(uid)?.owners||[];
      return owners.length!==1||owners[0].tableUid!==table.uid||owners[0].derived;
    })) return null;
    const impact=Shared.prismSourceModel.dependencyImpact(index,{datasetIds:physicalIds,analysisIds:[analysis.uid]});
    if(impact.potentiallyStaleAnalysisIds.length!==1||impact.potentiallyStaleAnalysisIds[0]!==analysis.uid
      ||impact.graphIds.length!==1||impact.graphIds[0]!==graphId) return null;
    const contract=retainedResultCacheContract(analysis,table,index,'analyses/survival/results.schema.json',
      [['Survival proportions',0,'y_single'],['# at risk',1,'y_single'],
        ['Curve comparison',2,'text'],['Data summary',3,'text']],(result,name)=>{
        const ids=result.raw.dataSets||[];
        const curve=name==='Survival proportions'||name==='# at risk';
        return ids.length===(name==='Curve comparison'?2:3)
          && (curve?!!result.raw.xDataSet&&!result.raw.rowTitlesDataSet:
            !!result.raw.rowTitlesDataSet&&!result.raw.xDataSet)
          && result.datasetUids.length===ids.length+1
          && ids.every(uid=>analysis.resultDatasetUids.includes(uid))
          && result.datasetUids.every(uid=>{
            const owners=index.datasetsByUid.get(uid)?.owners||[];
            return owners.length===1&&owners[0].derived&&owners[0].tableUid===result.uid;
          });
      });
    // #1482 qualified repeat edits of the result-only-invalidated production
    // copy. The retained materialized views must still be complete.
    return contract?{...contract,survivalPhysicalIds:physicalIds}:null;
  }

  function validatesSurvivalSourceEdit(before,after){
    if(!Array.isArray(before)||!Array.isArray(after)||!before.length||before.length!==after.length) return false;
    const time=value=>typeof value==='string'&&value.trim()!==''&&Number.isFinite(Number(value))&&Number(value)>=0;
    const valid=row=>row.length===5&&time(row[1])
      &&row.slice(2).filter(value=>value!=='').length===1
      &&row.slice(2).every(value=>['','0','1'].includes(value));
    if(before.some(row=>!valid(row))||after.some(row=>!valid(row))) return false;
    const domain=rows=>rows.reduce(([min,max],row)=>[Math.min(min,Number(row[1])),Math.max(max,Number(row[1]))],[Infinity,-Infinity]);
    const [min,max]=domain(before),[nextMin,nextMax]=domain(after);
    return min===nextMin&&max===nextMax&&before.every((row,i)=>row[0]===after[i][0]
      &&row.slice(2).every((value,j)=>(value==='')===(after[i][j+2]==='')));
  }

  // #1473: source-only edits on the native five-column all-pairs
  // Pearson/Spearman profile. Reuse its exact parameter-owner topology
  // validator. #1482 additionally qualifies confidence changes from 95 to
  // 90/99 percent; the writer must bind both cache removals to this source.
  function planCorrelationSourceCache(analysis,table,{index,graphId,document,binding,payload}={}){
    const raw=table?.raw;
    if(document?.formatVersion!=='1-2-0'||!index||!graphId||binding?.component!=='heatmap'
      ||raw?.format!=='column'||raw.dataFormat!=='y_single'||raw.xDataSet||raw.rowTitlesDataSet
      ||raw.dataSets?.length!==5||analysis.uid!==analysis.locator) return null;
    const lineage=Shared.prismSourceModel.resolveGraphLineage(index,graphId);
    const graphSheet=index.graphsByUidOrLocator.get(graphId)?.raw;
    if(!graphSheet||lineage.status!=='analysis-derived'||lineage.analysisUids.length!==1
      ||lineage.analysisUids[0]!==analysis.uid||lineage.sourceTableOwners.length!==1
      ||lineage.sourceTableOwners[0]!==table.uid
      ||!validateCorrelationParameterOwner(analysis,{index,binding,graphSheet,lineage,payload})) return null;
    const recipe=decodeCorrelationRecipe(analysis.parameters);
    const targetConfidence=payload.config.correlationConfidenceLevel;
    const origin=recipe.confidenceLevel;
    if(!((origin===95&&[90,95,99].includes(targetConfidence))
      ||(origin===99&&[90,99].includes(targetConfidence)))) return null;
    // #1496 qualified result-only-invalidated 95% source/repeat-combined
    // (to 99%) and fully invalidated 99% source/repeat-combined (to 90%).
    // Physical cache presence is checked independently by the writer.
    const correlationCacheStates=origin===99?['absent']:
      targetConfidence===90?['complete']:['complete','result-only-absent'];
    const impact=Shared.prismSourceModel.dependencyImpact(index,{datasetIds:raw.dataSets,analysisIds:[analysis.uid]});
    if(impact.potentiallyStaleAnalysisIds.length!==1||impact.potentiallyStaleAnalysisIds[0]!==analysis.uid
      ||impact.graphIds.length!==1||impact.graphIds[0]!==graphId) return null;
    const tables=[...index.tablesByUid.values()].filter(t=>t.originAnalysisUid===analysis.uid);
    return {resultSchema:analysisParameterContracts.CORRELATION.resultSchema,
      retainedResultTableIds:tables.map(t=>t.uid),
      allowAbsentResultCache:correlationCacheStates.some(state=>state!=='complete'),
      retainParameterCache:origin===95,correlationCacheStates,
      correlationSourceRecipe:recipe,correlationTargetConfidence:targetConfidence};
  }

  function planSourceDataCache(analysis, table, graphContext = null) {
    if(!ownsCalculatedSourceCache(analysis, table)) return null;
    if(analysis.analysisClass==='SURVIVAL') return planSurvivalSourceCache(analysis,table,graphContext||undefined);
    if(analysis.analysisClass==='CORRELATION') return planCorrelationSourceCache(analysis,table,graphContext||undefined);
    if(analysis.analysisClass === 'COLUMN_STATISTICS'){
      return planPrivateColumnStatisticsResultCache(analysis,table,graphContext||undefined);
    }
    if(analysis.analysisClass === 'NONLINEAR_REGRESSION' && graphContext){
      return planDirectDecaySourceCache(analysis, table, graphContext);
    }
    if(table.raw?.dataFormat !== 'y_single') return null;
    const c = analysis.parameters.content;
    if (!c) return null;
    const schema = analysis.parameters.$id;
    const sameKeys = (obj, expected) => !!obj && typeof obj === 'object'
      && Object.keys(obj).length === expected.length && expected.every(key => Object.hasOwn(obj, key));
    if (analysis.analysisClass === 'ROC_CURVE' && table.format === 'column') {
      const decoded = readAnalysisParameterFields(analysis);
      if (sameKeys(c, ['data', 'options', 'output']) && sameKeys(c.data, ['controlID', 'patientID'])
        && sameKeys(c.options, ['reportResultsAs', 'confidenceMethod', 'confidenceLevel'])
        && ((decoded?.values.confidenceLevel === 0.95 && decoded.values.rateCiMethod === 'clopper-pearson')
          || (decoded?.values.confidenceLevel === 0.99 && decoded.values.rateCiMethod === 'wilson'))) {
        return {resultSchema:analysisParameterContracts.ROC_CURVE.resultSchema};
      }
    }
    if (analysis.analysisClass === 'DESCRIPTIVE_STATISTICS'
      && ['column', 'xy'].includes(table.format)
      && schema === 'analyses/descriptive_statistics/parameters.schema.json'
      && sameKeys(c, ['data', 'calc', 'options', 'output'])
      && sameKeys(c.data, ['handleReplicatesAs']) && c.data.handleReplicatesAs === 'AVERAGE'
      && sameKeys(c.options, ['confidenceLevel', 'percentileLevel'])
      && c.options.confidenceLevel === 95 && c.options.percentileLevel === 90) {
      const enabled = ['sum', 'mean', 'meanCI', 'minMaxRange', 'median'];
      const disabled = ['coefficientOfVariation', 'skewnessAndKurtosis', 'medianCI', 'percentiles',
        'geometricMean', 'geometricMeanCI', 'harmonicMean', 'harmonicMeanCI', 'quadraticMean', 'quadraticMeanCI'];
      if (sameKeys(c.calc, [...enabled, ...disabled]) && enabled.every(key => c.calc[key] === true)
        && disabled.every(key => c.calc[key] === false)) {
        return {resultSchema:'analyses/descriptive_statistics/results.schema.json'};
      }
    }
    if (analysis.analysisClass === 'ONE_WAY_ANOVA' && table.format === 'column'
      && schema === 'analyses/one_way_anova/parameters.schema.json'
      && sameKeys(c, ['experimentalDesign', 'calc', 'repeatedMeasures', 'postTests', 'residuals', 'report', 'graph', 'output'])
      && c.experimentalDesign === 'ORDINARY_ANOVA' && c.repeatedMeasures?.method === 'GLM'
      && sameKeys(c.calc, ['modelComparisonAIC'])
      && sameKeys(c.postTests, ['type', 'pairwiseTests'])
      && sameKeys(c.residuals, ['diagnostics', 'graphs'])
      && sameKeys(c.report, ['descriptiveStatistics', 'goodnessOfFit']) && sameKeys(c.graph, ['ranks'])
      && c.calc?.modelComparisonAIC === false && c.postTests?.type === 'PAIRWISE_TESTS') {
      const pair = c.postTests.pairwiseTests, control = pair?.pairwiseDesign?.controlID?.col?.uid;
      if (sameKeys(pair, ['pairwiseDesign', 'multipleComparisons', 'graph', 'options'])
        && sameKeys(pair.pairwiseDesign, ['type', 'controlID', 'selectedPairIDList'])
        && Array.isArray(pair.pairwiseDesign.selectedPairIDList) && pair.pairwiseDesign.selectedPairIDList.length === 0
        && sameKeys(pair.options, ['swapDirection'])
        && pair?.pairwiseDesign?.type === 'CONTROL_VS_ALL' && analysis.inputDatasetUids.includes(control)
        && pair.multipleComparisons?.type === 'STATISTICAL'
        && pair.multipleComparisons.statistical?.test === 'DUNNET'
        && pair.multipleComparisons.statistical?.report?.adjustedPValues === true
        && pair.multipleComparisons.statistical?.options?.significanceLevel === 0.05
        && pair.options?.swapDirection === false
        && sameKeys(pair.graph, ['differences', 'confidenceIntervals']) && Object.values(pair.graph).every(value => value === false)
        && sameKeys(c.residuals?.graphs, ['residualsPlot', 'homoscedasticityPlot', 'qqPlot', 'heatMapPlot']) && Object.values(c.residuals.graphs).every(value => value === false)
        && sameKeys(c.residuals.diagnostics, ['normalityTests', 'heteroscedasticityTests'])
        && c.residuals.diagnostics?.normalityTests === false && c.residuals.diagnostics?.heteroscedasticityTests === true
        && c.report?.descriptiveStatistics === false && c.report?.goodnessOfFit === false && c.graph?.ranks === false) {
        return planPrivateAnovaResultCache(analysis,table,graphContext||undefined)
          || {resultSchema:'analyses/one_way_anova/results.schema.json'};
      }
    }
    return null;
  }

  function planAnalysisParameterFields(analysis,edits){
    const source=readAnalysisParameterFields(analysis);
    if(!source||!Array.isArray(edits)||!edits.length) throw new Error('Prism analysis parameter profile is unsupported.');
    const contract=analysisParameterContracts[analysis.analysisClass],{values}=source;
    const parameters=cloneJson(analysis.parameters),expected={...values},seen=new Set();
    for(const edit of edits){
      const key=edit?.field,field=contract.fields[key];
      if(!Object.hasOwn(contract.fields,key)||seen.has(key)
        || !Object.hasOwn(edit,'baseline')||!Object.is(edit.baseline,values[key])){
        throw new Error('Prism analysis parameter owner or baseline is invalid.');
      }
      seen.add(key);
      const native=field.codec.encode(edit.value);
      if(native===null||field.codec.decode(native)!==edit.value){
        throw new Error('Prism analysis parameter is not exactly representable.');
      }
      const parent=field.path.slice(0,-1).reduce((obj,part)=>obj[part],parameters);
      parent[field.path.at(-1)]=native;
      expected[key]=edit.value;
    }
    const reread=readAnalysisParameterFields({...analysis,parameters});
    if(!reread||Object.keys(expected).some(key=>!Object.is(expected[key],reread.values[key]))){
      throw new Error('Prism analysis parameters failed semantic readback.');
    }
    return {parameters,expected,cachePolicy:contract.cachePolicy,resultSchema:contract.resultSchema,
      parameterCachePolicy:contract.parameterCachePolicy || null,
      allowAbsentResultCache:contract.allowAbsentResultCache===true,
      changed:Object.keys(expected).some(key=>!Object.is(expected[key],values[key]))};
  }

  // A single native ROC result curve is a projection of two outcome columns,
  // not a new XY source. Verify the analysis and physical plot UUID chain
  // before passing original scores to the existing ROC adapter.
  function planNativeRocGraph(index, graphId, expectedSourceTableUid){
    const sourceModel = Shared.prismSourceModel;
    if(!index || !sourceModel?.resolveGraphLineage || !sourceModel?.resolveGraphPlotOccurrences) return null;
    const lineage = sourceModel.resolveGraphLineage(index, graphId);
    if(lineage.status !== 'analysis-derived' || lineage.sourceTableOwners.length !== 1
      || lineage.analysisUids.length !== 1 || lineage.inputs.length !== 1
      || lineage.sourceTableOwners[0] !== String(expectedSourceTableUid)) return null;
    const source = index.tablesByUid.get(lineage.sourceTableOwners[0]);
    const analysis = index.analysesByUid.get(lineage.analysisUids[0]);
    if(source?.kind !== 'source' || source.raw?.format !== 'column'
      || source.raw?.dataFormat !== 'y_single' || source.raw?.dataSets?.length !== 2
      || analysis?.raw?.isAllDataAnalyzed !== true || analysis.inputSheets?.length !== 1
      || analysis.inputSheets[0] !== source.sheetUid) return null;
    const sourceIds = source.raw.dataSets.map(nativeId);
    const roles = analysis.parameters?.content?.data || {};
    const roleIds = [nativeId(roles.controlID?.col), nativeId(roles.patientID?.col)];
    const settings = deriveRocSettings(analysis.raw, analysis.parameters, sourceIds);
    // The existing row-wise ROC adapter orders control then patient; the
    // ordinary ROC engine treats the second distinct class as positive.
    const labels = sourceIds.map(id => String(index.datasetsByUid.get(id)?.metadata?.title || '').trim());
    if(!settings || settings.reportResultsAs !== 'PERCENTAGE'
      || Object.keys(roles).some(key => !['controlID', 'patientID'].includes(key))
      || sourceIds.some((id, i) => !id || roleIds[i] !== id
      || analysis.inputDatasetUids?.[i] !== id)
      || analysis.inputDatasetUids?.length !== 2 || new Set(sourceIds).size !== 2
      || labels.some(label => !label) || labels[0] === labels[1] || labels[0] === '1') return null;
    const views = analysis.resultViews.filter(view => view.raw?.viewIdx === 2
      && view.raw?.name === 'ROC curve' && view.declaration?.title === 'ROC curve');
    if(views.length !== 1) return null;
    const resultSheetId = nativeId(views[0].raw.dataSheet);
    const resultDatasetId = lineage.inputs[0].datasetUid;
    const resultTables = [...index.tablesByUid.values()].filter(table => table.kind === 'derived'
      && table.originAnalysisUid === analysis.uid && table.sheetUid === resultSheetId
      && table.raw?.format === 'view' && table.raw?.dataFormat === 'y_single'
      && table.raw?.dataSets?.length === 1 && nativeId(table.raw.dataSets[0]) === resultDatasetId);
    if(resultTables.length !== 1 || !analysis.resultDatasetUids.includes(resultDatasetId)) return null;
    const plots = sourceModel.resolveGraphPlotOccurrences(index, graphId);
    const dataPlots = plots.occurrences.filter(plot => plot.status === 'native-id-verified');
    const references = plots.occurrences.filter(plot => plot.status === 'native-reference-plot');
    const plot = dataPlots[0];
    const graph = index.graphsByUidOrLocator.get(String(graphId));
    // A native reference-plot occurrence is not proof that the identity line
    // is enabled. Only its exact owner and equation record control visibility.
    const noReference = plots.occurrences.length === 1 && plot?.presentation.flags === 0x0840
      && plot.presentation.drawFlags === 12 && graph?.binaryInfo?.identityReferencePlotId === null;
    const identityReference = references.length === 1 && references[0].nativeDataSetId === 65535
      && references[0].plotObjectId === graph?.binaryInfo?.identityReferencePlotId;
    const hasReference = references.length === 1
      && (references[0].nativeDataSetId === 65533 || identityReference);
    const referenceLineVisible = identityReference
      && graph.binaryInfo.equationLines.some(line => line.plotObjectId === references[0].plotObjectId);
    const legendCandidate = graph?.binaryInfo?.seriesGraphLegendControlCandidate;
    const legendVisible = legendCandidate?.status === 'candidate'
      && [0, 1, 4, 6].includes(legendCandidate.flags)
      ? (legendCandidate.flags & 0x0002) !== 0 : null;
    if(plots.status !== 'complete' || dataPlots.length !== 1 || (!hasReference && !noReference)
      || plot.datasetUid !== resultDatasetId
      || plot.presentation.mode !== 0 || plot.presentation.code !== 2
      || plot.presentation.errorCode !== 0 || plot.presentation.connectLines !== true) return null;
    return { sourceTableUid: source.uid, sourceSheetId: source.sheetUid, analysisId: analysis.uid,
      sourceDatasetIds: sourceIds, resultDatasetId, plotIds: [plot.plotObjectId], settings,
      referenceLineVisible, ...(typeof legendVisible === 'boolean' ? {legendVisible} : {}) };
  }

  function nativeRocLegendControlIssue(plan){
    return plan && typeof plan.legendVisible !== 'boolean'
      ? 'The native ROC legend control is unverified; this analysis graph is not imported as editable.'
      : '';
  }

  // Native frequency graphs plot a *result* dataset, but the Histogram
  // component must receive original observations and calculate those bins.
  // Validate the complete UUID chain and known binning semantics before
  // authorizing the source-bound derived presentation. Saved result cells are
  // deliberately neither read nor used as histogram input.
  // Native automatic width and first/last center selection are independent.
  // Keep the accepted enums explicit; never infer UNKNOWN or freeze autoValue.
  function decodeNativeFrequencySettings(parameters){
    const c=parameters?.content,calc=c?.calc;
    const exactKeys=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)
      &&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
    const centers=['binCenterFirst','binCenterLast'].map(key=>calc?.[key]);
    const tabulateModes={VALUE_COUNT:'count',RELATIVE_FRACTIONS:'fraction',RELATIVE_PERCENTAGES:'percent'};
    const binningModes={AUTO_BINS:'auto',CUSTOM_BINS:'width',NO_BINS:'exact'};
    if(parameters?.$id!=='analyses/frequency_distribution/parameters.schema.json'
      ||!exactKeys(c,['data','calc','graph'])||!exactKeys(c.data,['handleReplicatesAs'])
      ||c.data.handleReplicatesAs!=='AVERAGE'
      ||!exactKeys(calc,['distributionType','tabulate','binWidth','binCenterFirst','binCenterLast'])
      ||!['FREQUENCY','CUMULATIVE_FREQUENCY'].includes(calc.distributionType)||!Object.hasOwn(tabulateModes,calc.tabulate)
      ||!exactKeys(calc.binWidth,['type','value','autoValue'])||!Object.hasOwn(binningModes,calc.binWidth.type)
      ||!Number.isFinite(calc.binWidth.value)||!(calc.binWidth.autoValue>0)||!Number.isFinite(calc.binWidth.autoValue)
      ||(calc.binWidth.type==='CUSTOM_BINS'&&!(calc.binWidth.value>0))
      ||centers.some(center=>!exactKeys(center,['isAuto','value','autoValue'])
        ||typeof center.isAuto!=='boolean'||!Number.isFinite(center.value)||!Number.isFinite(center.autoValue))
      ||(!centers[0].isAuto&&!centers[1].isAuto&&centers[1].value<centers[0].value)
      ||!exactKeys(c.graph,['create','graphType','yAxisScale'])
      ||c.graph.create!==true||c.graph.graphType!=='BAR'||c.graph.yAxisScale!=='LINEAR') return null;
    // Cumulative auto-width profiles and ordinary count custom/exact
    // profiles have independent numerical/native witnesses. Do not infer
    // an unqualified compound recipe from a known individual enum.
    if(calc.distributionType==='CUMULATIVE_FREQUENCY'&&centers.some(center=>!center.isAuto)) return null;
    if(calc.binWidth.type!=='AUTO_BINS'&&(calc.distributionType!=='FREQUENCY'||calc.tabulate!=='VALUE_COUNT')) return null;
    if(calc.binWidth.type==='NO_BINS'&&centers.some(center=>!center.isAuto)) return null;
    return {createMode:calc.distributionType==='CUMULATIVE_FREQUENCY'?'cumulative':'frequency',
      tabulateMode:tabulateModes[calc.tabulate],binningMode:binningModes[calc.binWidth.type],
      manualBinWidth:calc.binWidth.type==='CUSTOM_BINS'?calc.binWidth.value:null,
      firstCenterAuto:centers[0].isAuto,firstCenter:centers[0].isAuto?null:centers[0].value,
      lastCenterAuto:centers[1].isAuto,lastCenter:centers[1].isAuto?null:centers[1].value};
  }

  function planNativeFrequencyGraph(index, graphId){
    const sourceModel = Shared.prismSourceModel;
    if(!index || !sourceModel?.resolveGraphLineage) return null;
    const lineage = sourceModel.resolveGraphLineage(index, graphId);
    if(lineage.status !== 'analysis-derived' || lineage.sourceTableOwners.length !== 1
      || lineage.analysisUids.length !== 1 || lineage.inputs.length !== 1) return null;
    const source = index.tablesByUid?.get(lineage.sourceTableOwners[0]);
    const analysis = index.analysesByUid?.get(lineage.analysisUids[0]);
    const graph = index.graphsByUidOrLocator?.get(String(graphId));
    if(source?.kind !== 'source' || source.raw?.format !== 'column'
      || source.raw?.dataFormat !== 'y_single' || source.datasetUids.length !== 1
      || analysis?.analysisClass !== 'FREQUENCY_DISTRIBUTION'
      || analysis.raw?.isAllDataAnalyzed !== true
      || analysis.inputSheets?.length !== 1 || analysis.inputSheets[0] !== source.sheetUid
      || analysis.inputDatasetUids?.length !== 1
      || analysis.inputDatasetUids[0] !== source.datasetUids[0]
      || analysis.parameters?.$id !== 'analyses/frequency_distribution/parameters.schema.json') return null;
    const frequencySettings=decodeNativeFrequencySettings(analysis.parameters);
    if(!frequencySettings) return null;
    const resultTables = [...index.tablesByUid.values()].filter(table =>
      table.kind === 'derived' && table.originAnalysisUid === analysis.uid
      && table.raw?.format === 'view' && table.raw?.dataFormat === 'y_single');
    if(resultTables.length !== 1 || resultTables[0].raw?.dataSets?.length !== 1) return null;
    const resultId = String(resultTables[0].raw.dataSets[0]);
    if(!analysis.resultDatasetUids.includes(resultId)
      || graph?.inputRefs?.length !== 1 || graph.inputRefs[0]?.uid !== resultId
      || lineage.inputs[0]?.datasetUid !== resultId) return null;
    return {
      graphId: String(graphId), sourceSheetId: source.sheetUid,
      sourceTableUid: source.uid, analysisId: analysis.uid,
      sourceDatasetIds: [source.datasetUids[0]], resultDatasetId: resultId,
      // Preserve automatic binning: Graphitix recomputes the bins whenever
      // the original observations change, rather than freezing a saved width.
      frequencySettings
    };
  }

  // Validate the native graph's actual observation/curve identities before
  // authorizing even a partial derived-graph import. No native computed Y,
  // regression curve or saved fit result is used as a Graphitix observation.
  // Decode the bounded ordinary log-dose 4PL profile used with entered
  // means. Native automatic starts are not manual constraints and are
  // recomputed by the shared optimizer. No saved result is read here.
  function readNativeSummaryLogFit(parameters, datasetIds){
    const c=parameters?.content || {};
    const m=c.model || {}, eq=m.equation || {}, method=c.method || {}, ci=c.confidence || {};
    const curve=c.graph?.curve || {};
    const only=(obj,keys)=>obj && typeof obj==='object' && !Array.isArray(obj)
      && Object.keys(obj).every(key=>keys.includes(key));
    const agonist=eq.name==='log(agonist) vs. response -- Variable slope (four parameters)';
    const inhibitor=eq.name==='log(inhibitor) vs. response -- Variable slope (four parameters)';
    const center=agonist?'LogEC50':'LogIC50';
    const names=['Bottom','Top',center,'HillSlope'];
    if(parameters?.$id!=='analyses/nonlinear_regression/parameters.schema.json'
      || (!agonist&&!inhibitor)
      || String(eq.definition||'').trim()!=='Y=Bottom + (Top-Bottom)/(1+10^(('+center+'-X)*HillSlope))'
      || JSON.stringify(eq.parameters)!==JSON.stringify(names)
      || !Array.isArray(datasetIds) || !datasetIds.length || new Set(datasetIds).size!==datasetIds.length
      || !only(c,['data','model','interpolation','method','modelComparison','confidence','diagnostics','graph','summaryTable','flagging','output'])
      || !only(m,['equation','constraints','initialValues'])
      || !only(c.data,['handleReplicatesAs','range'])
      || !['INDIVIDUAL','AVERAGE'].includes(c.data.handleReplicatesAs)
      || !only(c.data.range,['minX','maxX']) || c.data.range.minX?.enabled!==false || c.data.range.maxX?.enabled!==false
      || !only(method,['fittingMethod','weighting','outliers','convergence'])
      || method.fittingMethod!=='LS' || method.weighting?.type!=='NO_WEIGHTING'
      || method.outliers?.method!=='DO_NOT_HANDLE'
      || method.convergence?.criteriaType!=='MEDIUM' || method.convergence?.switchToStrictCriteria!==true
      || method.convergence?.maxIterations!==1000
      || c.modelComparison?.type!=='NO_COMPARISON' || c.interpolation?.enabled!==false
      || !only(ci,['calcCI','calcSE','ciMethod','confidenceLevel','ciOutputFormat','calcCIForAmbiguous','ambiguityTestMethod'])
      || ci.calcCI!==true || ci.calcSE!==true || ci.ciMethod!=='WALD' || ci.confidenceLevel!==95
      || ci.calcCIForAmbiguous!==false || !['UNKNOWN','PAR_DEPENDENCY'].includes(ci.ambiguityTestMethod)
      || c.summaryTable?.enabled!==false
      || Object.entries(c.diagnostics||{}).some(([key,value])=>value===true&&!['r2','lfv','syx'].includes(key))
      || Object.values(c.flagging||{}).some(flag=>flag?.enabled===true)
      || !only(c.graph,['curve','curveBands','plots']) || c.graph.curveBands?.type!=='NONE'
      || !Array.isArray(c.graph.plots) || c.graph.plots.length
      || curve.minX?.isAuto!==true || curve.maxX?.isAuto!==true
      || !Number.isInteger(curve.pointCount) || curve.pointCount<2 || curve.pointCount>10000
      || !only(m.initialValues,names) || !only(m.constraints,names)) return null;
    const constraints={};
    for(const [name,rule] of Object.entries(m.constraints)){
      if(!only(rule,['type','value']) || rule.type!=='CONST' || !Number.isFinite(rule.value)) return null;
      constraints[name===center?'LogIC50':name]={fixed:true,value:rule.value};
    }
    if(Object.keys(constraints).length>=4 || (constraints.Bottom&&constraints.Top
      && constraints.Bottom.value>=constraints.Top.value)) return null;
    for(const name of names){
      const seeds=m.initialValues[name];
      if(!Array.isArray(seeds) || (seeds.length!==0 && seeds.length!==datasetIds.length)
        || seeds.some((seed,i)=>seed?.isAuto!==true || !Number.isFinite(seed.value)
          || nativeId(seed.dataSet?.col)!==datasetIds[i] || seed.dataSet.col.idx!==i)) return null;
    }
    return {regressionMode:'doseResponse4pl',fitMethod:'ols',doseResponseXScale:'log10',
      parameterConfidenceMethod:'wald',confidenceLevel:95,
      summaryObservationUnit:c.data.handleReplicatesAs==='AVERAGE'?'mean':'individual',
      parameterConstraintsJson:Object.keys(constraints).length?JSON.stringify(constraints):'',
      initialValuesJson:'',globalFitJson:'',fitRangeMinX:'',fitRangeMaxX:'',
      statType:'none',showLine:true,showCI:false,showPI:false};
  }

  function planNativeSummaryXGraph(index, graphId, binaryInfo){
    const lineage = Shared.prismSourceModel?.resolveGraphLineage(index, graphId);
    const occurrences = Shared.prismSourceModel?.resolveGraphPlotOccurrences(index, graphId,binaryInfo);
    if(lineage?.status !== 'analysis-derived' || lineage.sourceTableOwners.length !== 1
      || ![1,2].includes(lineage.analysisUids.length) || occurrences?.status !== 'complete') return null;
    const source = index.tablesByUid.get(lineage.sourceTableOwners[0]);
    const analyses=lineage.analysisUids.map(uid=>index.analysesByUid.get(uid));
    const transforms=analyses.filter(analysis=>analysis?.analysisClass==='TRNSFORM');
    if(transforms.length!==1) return null;
    const transform=transforms[0];
    if(source?.kind !== 'source' || !['y_sd', 'y_se', 'y_sd_n', 'y_se_n'].includes(source.raw?.dataFormat)
      || transform?.analysisClass !== 'TRNSFORM' || transform.inputSheets.length !== 1
      || transform.inputSheets[0] !== source.sheetUid) return null;
    const inputs = (source.raw.dataSets || []).map(nativeId);
    if(!inputs.length || new Set(inputs).size !== inputs.length
      || inputs.length !== transform.inputDatasetUids.length
      || inputs.some((uid,i) => uid !== transform.inputDatasetUids[i])) return null;
    const settings = deriveNativeTransformSettings(transform.raw, transform.parameters, source.raw, inputs);
    if(!settings) return null;
    const results = [...index.tablesByUid.values()].filter(table => table.kind === 'derived'
      && table.originAnalysisUid === transform.uid && table.raw?.format === 'view'
      && table.raw?.dataFormat === source.raw.dataFormat
      && (source.raw.format !== 'xy' || !!table.raw.xDataSet));
    if(results.length !== 1) return null;
    const ids = (results[0].raw.dataSets || []).map(nativeId);
    if(ids.length !== inputs.length || new Set(ids).size !== ids.length
      || ids.some(id => !transform.resultDatasetUids.includes(id))) return null;
    const plots = occurrences.occurrences.slice().sort((a,b)=>a.dataSetIndex-b.dataSetIndex);
    if(!plots.length || plots.some((plot,i)=>plot.dataSetIndex !== i || plot.status !== 'native-id-verified'
      || !plot.upstreamNativeAnalyses?.includes(transform.uid))
      || new Set(plots.map(plot=>plot.datasetUid)).size !== plots.length) return null;
    const observed=plots.filter(plot=>ids.includes(plot.datasetUid));
    const curves=plots.filter(plot=>!ids.includes(plot.datasetUid));
    if(!observed.length) return null;
    const plan={sourceSheetId:source.sheetUid, sourceDatasetIds:observed.map(plot=>inputs[ids.indexOf(plot.datasetUid)]),
      plotIds:observed.map(plot=>String(plot.plotObjectId)), transform:settings};
    if(analyses.length===1) return curves.length?null:plan;
    if(!isNativeLogXTransform(settings)) return null;
    const fit=analyses.find(analysis=>analysis!==transform);
    if(fit?.analysisClass!=='NONLINEAR_REGRESSION' || fit.raw?.isAllDataAnalyzed!==true
      || fit.inputSheets?.length!==1 || fit.inputSheets[0]!==results[0].sheetUid
      || fit.inputDatasetUids?.length!==ids.length || fit.inputDatasetUids.some((uid,i)=>uid!==ids[i])
      || !curves.length || curves.length>observed.length
      || observed.some(plot=>plot.presentation?.symbolVisible!==true || plot.presentation?.connectLines!==false)
      || curves.some(plot=>plot.presentation?.symbolVisible!==false || plot.presentation?.connectLines!==true
        || !plot.upstreamNativeAnalyses?.includes(fit.uid) || !fit.resultDatasetUids.includes(plot.datasetUid))) return null;
    const controls=readNativeSummaryLogFit(fit.parameters,ids);
    if(!controls) return null;
    // Each admitted Curve view contains exactly one curve for each ordered
    // analysis input. Require matching dataset metadata as an independent
    // witness. A graph may display a strict subset of the fitted curves,
    // but every displayed curve must belong to one observed dataset.
    const viewIds=fit.resultViews.filter(view=>[2,3].includes(view.raw?.viewIdx)
      && view.raw?.name==='Curve' && view.declaration?.title==='Curve').map(view=>nativeId(view.raw.dataSheet));
    const curveTables=[...index.tablesByUid.values()].filter(table=>table.kind==='derived'
      && table.originAnalysisUid===fit.uid && viewIds.includes(table.sheetUid)
      && table.raw?.format==='view' && table.raw?.dataFormat==='y_single'
      && table.raw.dataSets?.length===ids.length);
    const matches=curveTables.filter(table=>curves.every(plot=>table.raw.dataSets.includes(plot.datasetUid)));
    if(matches.length!==1) return null;
    const curveIds=matches[0].raw.dataSets;
    if(new Set(curveIds).size!==ids.length || curveIds.some(uid=>!fit.resultDatasetUids.includes(uid))) return null;
    const title=uid=>String(index.datasetsByUid.get(uid)?.metadata?.title||'').trim();
    if(curveIds.some((uid,i)=>title(uid)!==title(ids[i]))) return null;
    const observedIndices=observed.map(plot=>ids.indexOf(plot.datasetUid));
    if(curves.some(plot=>!observedIndices.includes(curveIds.indexOf(plot.datasetUid)))) return null;
    const curveByInput = new Map(curves.map(plot=>[curveIds.indexOf(plot.datasetUid),String(plot.plotObjectId)]));
    return {...plan,fit:{analysisId:fit.uid,controls},
      curvePlotIds:curves.map(plot=>String(plot.plotObjectId)),
      fitCurveBindings:observed.map((plot,i)=>({
        sourcePlotId:String(plot.plotObjectId),curvePlotId:curveByInput.get(observedIndices[i])??null
      }))};
  }

  function planNativeXTransformGraph(index, graphId, binaryInfo){
    const sourceModel = Shared.prismSourceModel;
    if(!index || !sourceModel?.resolveGraphLineage || !sourceModel?.resolveGraphPlotOccurrences){
      return null;
    }
    const lineage = sourceModel.resolveGraphLineage(index, graphId);
    const occurrences = sourceModel.resolveGraphPlotOccurrences(index, graphId, binaryInfo);
    if(lineage.status !== 'analysis-derived' || lineage.sourceTableOwners.length !== 1
      || occurrences.status !== 'complete') return null;
    const sourceTable = index.tablesByUid?.get(lineage.sourceTableOwners[0]);
    if(sourceTable?.kind !== 'source' || !['xy', 'column', 'grouped'].includes(sourceTable.raw?.format)
      || !['y_single', 'y_replicates'].includes(sourceTable.raw?.dataFormat)) return null;
    const inputIds = Array.isArray(sourceTable.raw.dataSets) ? sourceTable.raw.dataSets.map(nativeId) : [];
    if(!inputIds.length || new Set(inputIds).size !== inputIds.length) return null;
    const transforms = lineage.analysisUids.map(uid => index.analysesByUid.get(uid))
      .filter(analysis => analysis?.analysisClass === 'TRNSFORM');
    if(transforms.length !== 1) return null;
    const transform = transforms[0];
    const nativeDescriptor = {
      sheet: transform.raw, parameters: transform.parameters,
      inputSheets: transform.inputSheets, inputDatasets: transform.inputDatasetUids,
      sourceTable: { sheetId: sourceTable.sheetUid, format: sourceTable.raw.format,
        dataFormat: sourceTable.raw.dataFormat, xDataSet: sourceTable.raw.xDataSet,
        datasetIds: inputIds }
    };
    const mapping = mapNativeAnalysisParameters(nativeDescriptor);
    if(mapping.engine !== 'dataTransforms' || !mapping.settings
      || transform.inputSheets.length !== 1 || transform.inputSheets[0] !== sourceTable.sheetUid
      || inputIds.length !== transform.inputDatasetUids.length
      || inputIds.some((uid, i) => transform.inputDatasetUids[i] !== uid)) return null;
    const resultTables = [...index.tablesByUid.values()].filter(table =>
      table.kind === 'derived' && table.originAnalysisUid === transform.uid
      && table.raw?.format === 'view' && table.raw?.dataFormat === sourceTable.raw.dataFormat
      && (sourceTable.raw.replicatesCount || 1) === (table.raw.replicatesCount || 1)
      && (sourceTable.raw.format !== 'xy' || !!table.raw.xDataSet));
    if(resultTables.length !== 1) return null;
    const observedIds = (resultTables[0].raw.dataSets || []).map(nativeId);
    if(observedIds.length !== inputIds.length || new Set(observedIds).size !== observedIds.length
      || !observedIds.every(uid => transform.resultDatasetUids.includes(uid))) return null;
    const plots = occurrences.occurrences.filter(plot => observedIds.includes(plot.datasetUid));
    if(plots.length !== observedIds.length || plots.some(plot => plot.status !== 'native-id-verified')) return null;
    const omitted = occurrences.occurrences.filter(plot => !observedIds.includes(plot.datasetUid));
    const resultPlotIds = observedIds.map(uid => plots.find(plot => plot.datasetUid === uid)?.plotObjectId);
    if(resultPlotIds.some(id => id == null) || new Set(resultPlotIds).size !== resultPlotIds.length) return null;
    const basePlan = {
      sourceSheetId: sourceTable.sheetUid, sourceTableUid: sourceTable.uid,
      graphId: String(graphId), transformAnalysisId: transform.uid,
      observedSourceDatasetIds: inputIds, observedResultDatasetIds: observedIds,
      observedPlotIds: resultPlotIds.map(String),
      omittedPlotIds: omitted.map(plot => String(plot.plotObjectId)),
      omittedAnalysisIds: [...new Set(omitted.flatMap(plot => plot.upstreamNativeAnalyses || []))]
        .filter(uid => uid !== transform.uid),
      transform: mapping.settings
    };
    if(lineage.analysisUids.length === 1) return omitted.length ? null : basePlan;
    const fitUids = lineage.analysisUids.filter(uid =>
      index.analysesByUid.get(uid)?.analysisClass === 'NONLINEAR_REGRESSION');
    const fit = fitUids.length === 1 ? index.analysesByUid.get(fitUids[0]) : null;
    // This bounded projection recognizes exactly one X transform followed by
    // one fit. It must never silently hide a foreign series or import native
    // computed curves as Graphitix observations. The fit inputs must match
    // the transformed observations (not the original X/Y datasets).
    if(lineage.analysisUids.length !== 2 || !fit || !omitted.length
      || fit.inputSheets?.length !== 1 || fit.inputSheets[0] !== resultTables[0].sheetUid
      || fit.inputDatasetUids?.length !== observedIds.length
      || fit.inputDatasetUids.some((uid, index) => uid !== observedIds[index])
      || omitted.some(plot => !fit.resultDatasetUids.includes(plot.datasetUid)
        || !plot.upstreamNativeAnalyses?.includes(fit.uid)
        || !plot.upstreamNativeAnalyses?.includes(transform.uid))){
      return null;
    }
    const fitRecipe = isNativeLogXTransform(mapping.settings) ? deriveLogAgonistCurveRecipe(fit, observedIds) : null;
    return { ...basePlan, ...(fitRecipe ? { fitRecipe } : {}) };
  }

  // A native one-phase decay graph contains observed source data and a
  // separate fitted-curve plot. Authorize a parameter-only recipe only when
  // the entire plot-to-input analysis lineage and fit settings are verified.
  function planNativeOnePhaseDecayGraph(index, graphId, binaryInfo){
    const sourceModel = Shared.prismSourceModel;
    const occurrences = sourceModel?.resolveGraphPlotOccurrences?.(index, graphId, binaryInfo);
    const lineage = sourceModel?.resolveGraphLineage?.(index, graphId);
    if(!index || occurrences?.status !== 'complete' || lineage?.status !== 'mixed-source-derived'
      || lineage.sourceTableOwners?.length !== 1 || occurrences.occurrences?.length !== 2) return null;
    const source = index.tablesByUid?.get(lineage.sourceTableOwners[0]);
    if(source?.kind !== 'source' || source.raw?.format !== 'xy'
      || source.raw?.dataFormat !== 'y_replicates'
      || !source.raw.xDataSet || source.raw.dataSets?.length !== 1) return null;
    const sourceId = nativeId(source.raw.dataSets[0]);
    const observed = occurrences.occurrences.filter(plot => plot.sourceRole === 'source'
      && plot.status === 'native-id-verified' && plot.datasetUid === sourceId
      && plot.presentation?.symbolVisible === true && plot.presentation?.connectLines === false);
    const curves = occurrences.occurrences.filter(plot => plot.sourceRole === 'derived'
      && plot.status === 'native-id-verified' && plot.presentation?.connectLines === true
      && plot.presentation?.symbolVisible === false);
    if(observed.length !== 1 || curves.length !== 1
      || (curves[0].presentation?.mode == null && curves[0].presentation?.generatedCurveBand !== true)) return null;
    const parentIds = curves[0].upstreamNativeAnalyses || [];
    if(parentIds.length !== 1 || !lineage.analysisUids?.includes(parentIds[0])) return null;
    const analysis = index.analysesByUid?.get(parentIds[0]);
    if(!analysis || analysis.analysisClass !== 'NONLINEAR_REGRESSION'
      || analysis.raw?.isAllDataAnalyzed !== true
      || analysis.inputSheets?.length !== 1 || analysis.inputSheets[0] !== source.sheetUid
      || analysis.inputDatasetUids?.length !== 1 || analysis.inputDatasetUids[0] !== sourceId
      || analysis.raw?.inputDataSets?.length !== 1
      || nativeId(analysis.raw.inputDataSets[0]) !== sourceId
      || analysis.raw?.inputSheets?.length !== 1
      || nativeId(analysis.raw.inputSheets[0]) !== source.sheetUid
      || !analysis.resultDatasetUids?.includes(curves[0].datasetUid)) return null;
    const params = analysis.parameters;
    const c = params?.content || {};
    const equation = c.model?.equation || {};
    const method = c.method || {};
    const bands = c.graph?.curveBands || {};
    const limits = c.data?.range || {};
    const seedNames = ['Y0', 'Plateau', 'K'];
    const sameKeys = (obj, keys) => obj && typeof obj === 'object'
      && !Array.isArray(obj) && Object.keys(obj).every(key => keys.includes(key));
    const boundSeed = name => {
      const values = c.model?.initialValues?.[name];
      if(!Array.isArray(values) || values.length !== 1) return null;
      const item = values[0];
      const declared = analysis.raw?.inputDataSets?.[0];
      if(item?.isAuto !== true || nativeId(item?.dataSet?.col) !== sourceId
        || Number(item.dataSet.col.idx) !== 0
        || String(item.dataSet.col.title || '') !== String(declared?.title || '')
        || !Number.isFinite(item.value)) return null;
      return item.value;
    };
    if(params?.$id !== 'analyses/nonlinear_regression/parameters.schema.json'
      || analysis.raw?.isAllDataAnalyzed !== true
      || equation.name !== 'One phase decay'
      || String(equation.definition || '').trim() !== 'Y=(Y0 - Plateau)*exp(-K*X) + Plateau'
      || JSON.stringify(equation.parameters) !== JSON.stringify(seedNames)
      || !sameKeys(c.model?.constraints, ['K'])
      || c.model.constraints.K?.type !== 'GREATER' || c.model.constraints.K.value !== 0
      || seedNames.some(name => boundSeed(name) === null)
      || c.data?.handleReplicatesAs !== 'INDIVIDUAL'
      || limits.minX?.enabled !== false || limits.maxX?.enabled !== false
      || method.fittingMethod !== 'LS' || method.weighting?.type !== 'NO_WEIGHTING'
      || method.outliers?.method !== 'DO_NOT_HANDLE'
      || c.modelComparison?.type !== 'NO_COMPARISON'
      || c.interpolation?.enabled !== false
      || c.confidence?.ciMethod !== 'PROFILE_LIKELIHOOD'
      || c.confidence?.calcCI !== true || c.confidence?.confidenceLevel !== 95
      || bands.type !== 'CONFIDENCE' || bands.level !== 95
      || c.graph?.curve?.minX?.isAuto !== true || c.graph?.curve?.maxX?.isAuto !== true
      || !Number.isInteger(c.graph.curve.pointCount) || c.graph.curve.pointCount < 2
      || c.graph.curve.pointCount > 10000
      || Object.values(c.flagging || {}).some(flag => flag?.enabled === true)) return null;
    return {
      analysisId: analysis.uid, modelId: 'onePhaseDecay', method: 'ols',
      xScale: 'linear', datasetIds: [sourceId], sourceSheetId: source.sheetUid,
      observedPlotIds: [String(observed[0].plotObjectId)],
      fittedPlotIds: [String(curves[0].plotObjectId)],
      recomputedPlotIds: curves[0].presentation.generatedCurveBand === true
        ? [String(curves[0].plotObjectId)] : [],
      confidenceBand: 'confidence', confidenceLevel: 95,
      parameterConfidenceMethod: 'profile-likelihood',
      initialValuesByDataset: { [sourceId]: Object.fromEntries(seedNames.map(name => [name, boundSeed(name)])) },
      curvePointCount: c.graph.curve.pointCount
    };
  }

  // One parameter contract for concentration-scale nonlinear OLS, independent
  // of whether the native graph displays individual replicates or entered
  // independent moments. Graph-specific UUID/style admission is separate.
  function readNativeConcentration4PLProfile(params, sourceIds, sourceTitles = null){
    const content = params?.content || {};
    const equation = content.model?.equation || {};
    const method = content.method || {};
    const confidence = content.confidence || {};
    const curve = content.graph?.curve || {};
    const seedNames = ['Bottom', 'Top', 'IC50', 'HillSlope'];
    const initialValuesByDataset = Object.create(null);
    const constraintKeys = Object.keys(content.model?.constraints || {});
    for(const name of seedNames){
      const values = content.model?.initialValues?.[name];
      if(!Array.isArray(values) || values.length !== sourceIds.length) return null;
      for(const [position, id] of sourceIds.entries()){
        const matches = values.filter(item => nativeId(item?.dataSet?.col) === id);
        if(matches.length !== 1) return null;
        const item = matches[0];
        const column = item.dataSet?.col;
        if(item.isAuto !== true || !Number.isFinite(item.value)
          || Number(column.idx) !== position
          || (sourceTitles?.[position] != null && String(column.title || '').trim() !== sourceTitles[position])) return null;
        (initialValuesByDataset[id] ||= {})[name] = item.value;
      }
    }
    const bands = content.graph?.curveBands || {};
    if(Object.keys(content.model?.initialValues || {}).some(name => !seedNames.includes(name))) return null;
    if(params?.$id !== 'analyses/nonlinear_regression/parameters.schema.json'
      || equation.name !== 'Sigmoidal, 4PL, X is concentration'
      || String(equation.definition || '').trim() !== 'Y=Bottom + (Top-Bottom)/(1+(IC50/X)^HillSlope)'
      || JSON.stringify(equation.parameters) !== JSON.stringify(seedNames)
      || content.data?.handleReplicatesAs !== 'INDIVIDUAL'
      || content.data?.range?.minX?.enabled !== false
      || content.data?.range?.maxX?.enabled !== false
      || method.fittingMethod !== 'LS' || method.weighting?.type !== 'NO_WEIGHTING'
      || method.outliers?.method !== 'DO_NOT_HANDLE'
      || method.convergence?.criteriaType !== 'MEDIUM'
      || method.convergence?.switchToStrictCriteria !== true
      || method.convergence?.maxIterations !== 1000
      || content.modelComparison?.type !== 'NO_COMPARISON'
      || content.interpolation?.enabled !== false
      || confidence.ciMethod !== 'PROFILE_LIKELIHOOD'
      || confidence.calcCI !== true || confidence.confidenceLevel !== 95
      || !['NONE','CONFIDENCE','PREDICTION'].includes(bands.type)
      || (bands.type !== 'NONE' && bands.level !== confidence.confidenceLevel)
      || constraintKeys.length !== 0
      || curve.minX?.isAuto !== true || curve.maxX?.isAuto !== true
      || !Number.isInteger(curve.pointCount) || curve.pointCount < 2 || curve.pointCount > 10000
      || Object.values(content.flagging || {}).some(flag => flag?.enabled === true)) return null;

    return { initialValuesByDataset, curvePointCount: curve.pointCount,
      confidenceLevel: confidence.confidenceLevel, bandType: bands.type };
  }

  // Prism can store the original concentration scale and one result curve for
  // each source series in an XY graph. Recompute those curves through
  // Scatter's ordinary 4PL engine; never import result-table coordinates.
  function planNativeRawDoseResponseGraph(index, graphId){
    const sourceModel = Shared.prismSourceModel;
    const occurrences = sourceModel?.resolveGraphPlotOccurrences?.(index, graphId);
    const lineage = sourceModel?.resolveGraphLineage?.(index, graphId);
    if(!index || occurrences?.status !== 'complete'
      || lineage?.status !== 'mixed-source-derived'
      || lineage.sourceTableOwners?.length !== 1) return null;
    const source = index.tablesByUid?.get(lineage.sourceTableOwners[0]);
    if(source?.kind !== 'source' || source.raw?.format !== 'xy'
      || source.raw?.dataFormat !== 'y_replicates' || !source.raw.xDataSet) return null;
    const sourceIds = (source.raw.dataSets || []).map(nativeId);
    if(sourceIds.length < 1 || sourceIds.some(id => !id)
      || new Set(sourceIds).size !== sourceIds.length
      || occurrences.occurrences.length !== sourceIds.length * 2) return null;

    const sourcePlots = occurrences.occurrences.filter(plot => plot.sourceRole === 'source');
    const curvePlots = occurrences.occurrences.filter(plot => plot.sourceRole === 'derived');
    if(sourcePlots.length !== sourceIds.length || curvePlots.length !== sourceIds.length
      || sourcePlots.some(plot => plot.status !== 'native-id-verified'
        || plot.role !== 'dataset' || !sourceIds.includes(plot.datasetUid)
        || plot.presentation?.symbolVisible !== true || plot.presentation?.connectLines !== false)
      || curvePlots.some(plot => plot.status !== 'native-id-verified'
        || plot.role !== 'dataset' || plot.presentation?.symbolVisible !== false
        || plot.presentation?.connectLines !== true)) return null;
    if(new Set(sourcePlots.map(plot => plot.datasetUid)).size !== sourceIds.length
      || new Set(curvePlots.map(plot => plot.datasetUid)).size !== curvePlots.length) return null;

    const analysisIds = [...new Set(curvePlots.flatMap(plot => plot.upstreamNativeAnalyses || []))];
    if(analysisIds.length !== 1 || lineage.analysisUids?.length !== 1
      || lineage.analysisUids[0] !== analysisIds[0]
      || curvePlots.some(plot => plot.upstreamNativeAnalyses?.length !== 1
        || plot.upstreamNativeAnalyses[0] !== analysisIds[0])) return null;
    const analysis = index.analysesByUid?.get(analysisIds[0]);
    if(!analysis || analysis.analysisClass !== 'NONLINEAR_REGRESSION'
      || analysis.inputSheets?.length !== 1 || analysis.inputSheets[0] !== source.sheetUid
      || analysis.inputDatasetUids?.length !== sourceIds.length
      || sourceIds.some((id, position) => analysis.inputDatasetUids[position] !== id)
      || analysis.raw?.inputSheets?.length !== 1
      || nativeId(analysis.raw.inputSheets[0]) !== source.sheetUid
      || analysis.raw?.inputDataSets?.length !== sourceIds.length
      || sourceIds.some((id, position) => nativeId(analysis.raw.inputDataSets[position]) !== id)
      || curvePlots.some(plot => !analysis.resultDatasetUids?.includes(plot.datasetUid))) return null;

    // Bind each result curve to its source by the native dataset title. Prism
    // may reorder result plots, so graph position is never a source identity.
    const sourceTitleToId = new Map();
    for(const id of sourceIds){
      const title = String(index.datasetsByUid?.get(id)?.metadata?.title || '').trim();
      if(!title || sourceTitleToId.has(title)) return null;
      sourceTitleToId.set(title, id);
    }
    const fittedPlotBySourceId = new Map();
    for(const plot of curvePlots){
      const title = String(index.datasetsByUid?.get(plot.datasetUid)?.metadata?.title || '').trim();
      const sourceId = sourceTitleToId.get(title);
      if(!sourceId || fittedPlotBySourceId.has(sourceId)) return null;
      fittedPlotBySourceId.set(sourceId, String(plot.plotObjectId));
    }
    if(sourceIds.some(id => !fittedPlotBySourceId.has(id))) return null;
    const curveIds = curvePlots.map(plot => plot.datasetUid);
    const resultTables = [...index.tablesByUid.values()].filter(table =>
      table.kind === 'derived' && table.originAnalysisUid === analysis.uid
      && table.raw?.format === 'view' && table.raw?.dataFormat === 'y_single'
      && Array.isArray(table.raw?.dataSets)
      && curveIds.every(id => table.raw.dataSets.map(nativeId).includes(id)));
    if(resultTables.length !== 1
      || resultTables[0].raw.dataSets.length !== curveIds.length
      || resultTables[0].raw.dataSets.map(nativeId).some(id => !curveIds.includes(id))) return null;

    const profile = readNativeConcentration4PLProfile(analysis.parameters, sourceIds,
      sourceIds.map(id => String(index.datasetsByUid.get(id)?.metadata?.title || '').trim()));
    if(!profile || profile.bandType !== 'NONE') return null;
    const { initialValuesByDataset, curvePointCount } = profile;

    return {
      graphId: String(graphId), sourceSheetId: source.sheetUid, sourceTableUid: source.uid,
      analysisId: analysis.uid, modelId: 'doseResponse4pl', xScale: 'raw-concentration',
      method: 'ols', confidenceLevel: 95, parameterConfidenceMethod: 'profile-likelihood',
      datasetIds: sourceIds.slice(), initialValuesByDataset,
      observedSourceDatasetIds: sourceIds.slice(),
      observedPlotIds: sourceIds.map(id => String(sourcePlots.find(plot => plot.datasetUid === id).plotObjectId)),
      fittedPlotIds: sourceIds.map(id => fittedPlotBySourceId.get(id)),
      omittedPlotIds: [], curvePointCount
    };
  }

  // A native Survival curve can be admitted when every plotted result UUID
  // belongs to the analysis' Survival proportions view and maps by a unique
  // dataset title to the original source groups. The ordinary Survival
  // component then recomputes Kaplan-Meier curves from the raw observations.
  // Native result tables and cached statistical answers never become inputs.
  function planNativeSurvivalGraph(index, graphId, expectedSourceTableUid = '', binaryInfo){
    const sourceModel = Shared.prismSourceModel;
    if(!index || !sourceModel?.resolveGraphLineage || !sourceModel?.resolveGraphPlotOccurrences){
      return null;
    }
    const lineage = sourceModel.resolveGraphLineage(index, graphId);
    const occurrences = sourceModel.resolveGraphPlotOccurrences(index, graphId, binaryInfo);
    if(lineage.status !== 'analysis-derived' || lineage.sourceTableOwners?.length !== 1
      || lineage.analysisUids?.length !== 1 || occurrences.status !== 'complete') return null;
    const source = index.tablesByUid?.get(lineage.sourceTableOwners[0]);
    const analysis = index.analysesByUid?.get(lineage.analysisUids[0]);
    const graph = index.graphsByUidOrLocator?.get(String(graphId));
    if(source?.kind !== 'source' || source.raw?.format !== 'survival'
      || source.raw?.dataFormat !== 'y_single'
      || (expectedSourceTableUid && source.uid !== String(expectedSourceTableUid))) return null;
    const sourceIds = (source.raw.dataSets || []).map(nativeId);
    if(sourceIds.length < 2 || sourceIds.some(id => !id)
      || new Set(sourceIds).size !== sourceIds.length
      || lineage.inputs?.length !== sourceIds.length
      || !analysis || analysis.analysisClass !== 'SURVIVAL'
      || analysis.raw?.isAllDataAnalyzed !== true
      || analysis.inputSheets?.length !== 1 || analysis.inputSheets[0] !== source.sheetUid
      || analysis.inputDatasetUids?.length !== sourceIds.length
      || sourceIds.some((id, position) => analysis.inputDatasetUids[position] !== id)
      || analysis.raw?.inputSheets?.length !== 1
      || nativeId(analysis.raw.inputSheets[0]) !== source.sheetUid
      || analysis.raw?.inputDataSets?.length !== sourceIds.length
      || sourceIds.some((id, position) => nativeId(analysis.raw.inputDataSets[position]) !== id)) return null;

    const sourceTitleToIndex = new Map();
    for(const [sourceIndex, id] of sourceIds.entries()){
      const title = String(index.datasetsByUid?.get(id)?.metadata?.title || '').trim();
      if(!title || sourceTitleToIndex.has(title)) return null;
      sourceTitleToIndex.set(title, sourceIndex);
    }
    const proportionViews = (analysis.resultViews || []).filter(view =>
      String(view?.declaration?.title || view?.raw?.name || '').trim() === 'Survival proportions');
    if(proportionViews.length !== 1) return null;
    const resultSheetId = nativeId(proportionViews[0]?.raw?.dataSheet);
    if(!resultSheetId) return null;
    const resultTables = [...index.tablesByUid.values()].filter(table =>
      table.kind === 'derived' && table.originAnalysisUid === analysis.uid
      && table.sheetUid === resultSheetId && ['view', 'xy'].includes(table.raw?.format)
      && table.raw?.dataFormat === 'y_single'
      && Array.isArray(table.raw?.dataSets));
    if(resultTables.length !== 1) return null;
    const resultIds = resultTables[0].raw.dataSets.map(nativeId);
    const graphInputIds = (graph?.inputRefs || []).map(ref => nativeId(ref?.uid));
    if(resultIds.length !== sourceIds.length || resultIds.some(id => !id)
      || new Set(resultIds).size !== resultIds.length
      || graphInputIds.length !== resultIds.length || graphInputIds.some(id => !id)
      || new Set(graphInputIds).size !== graphInputIds.length
      || resultIds.some(id => !graphInputIds.includes(id))) return null;

    const resultToSourceIndex = new Map();
    for(const id of resultIds){
      if(!analysis.resultDatasetUids?.includes(id)) return null;
      const title = String(index.datasetsByUid?.get(id)?.metadata?.title || '').trim();
      const sourceIndex = sourceTitleToIndex.get(title);
      if(!title || sourceIndex == null || resultToSourceIndex.has(id)) return null;
      resultToSourceIndex.set(id, sourceIndex);
    }
    if(resultToSourceIndex.size !== sourceIds.length
      || sourceIds.some((_, position) => ![...resultToSourceIndex.values()].includes(position))) return null;

    const plots = occurrences.occurrences;
    if(plots.length !== graphInputIds.length
      || plots.some(plot => plot.status !== 'native-id-verified' || plot.role !== 'dataset'
        || plot.sourceRole !== 'derived' || !Number.isInteger(plot.plotObjectId)
        || !graphInputIds.includes(plot.datasetUid)
        || plot.upstreamNativeAnalyses?.length !== 1
        || plot.upstreamNativeAnalyses[0] !== analysis.uid
        || !resultToSourceIndex.has(plot.datasetUid))
      || new Set(plots.map(plot => plot.plotObjectId)).size !== plots.length
      || new Set(plots.map(plot => plot.datasetUid)).size !== plots.length) return null;

    const settings = deriveSurvivalSettings(analysis.raw, analysis.parameters, sourceIds);
    const content = analysis.parameters?.content || {};
    const postTests = content.postTests || null;
    if(!settings || Object.keys(content).some(key => !['data', 'calc', 'graph', 'output', 'postTests'].includes(key))
      || (postTests && (postTests.type !== 'NO_TESTS'
        || postTests.pairwiseTests?.pairwiseDesign?.type !== 'NO_TESTS'))
      || Object.keys(content.data || {}).some(key => !['eventCode', 'censorCode'].includes(key))) return null;

    const graphIndexesBySourceIndex = new Map();
    graphInputIds.forEach((id, graphIndex) => {
      const sourceIndex = resultToSourceIndex.get(id);
      if(graphIndexesBySourceIndex.has(sourceIndex)) return;
      graphIndexesBySourceIndex.set(sourceIndex, graphIndex);
    });
    if(graphIndexesBySourceIndex.size !== sourceIds.length) return null;
    const plotIdsBySourceIndex = new Map();
    plots.forEach(plot => {
      const sourceIndex = resultToSourceIndex.get(plot.datasetUid);
      if(plotIdsBySourceIndex.has(sourceIndex)) return;
      plotIdsBySourceIndex.set(sourceIndex, String(plot.plotObjectId));
    });
    if(plotIdsBySourceIndex.size !== sourceIds.length) return null;
    return {
      graphId: String(graphId), sourceSheetId: source.sheetUid, sourceTableUid: source.uid,
      analysisId: analysis.uid, resultSheetId,
      sourceDatasetIds: sourceIds.slice(), resultDatasetIds: resultIds.slice(),
      sourceIndexes: sourceIds.map((_, position) => position),
      graphIndexes: sourceIds.map((_, position) => graphIndexesBySourceIndex.get(position)),
      plotIds: sourceIds.map((_, position) => plotIdsBySourceIndex.get(position)),
      settings: {
        showCensoredSubjects: settings.showCensoredSubjects,
        showRiskTable: settings.showRiskTable,
        errorBars: settings.errorBars,
        probabilityAs: settings.probabilityAs
      }
    };
  }

  // A new Prism analysis family needs ONE mapping to existing Graphitix
  // controls. Data access, execution, publication and persistence remain the
  // responsibility of that component's normal statistics lifecycle.
  // Admit the independently verified complete entered-mean factorial profile.
  // The ordinary full model, comparison family, direction and decision level
  // must all agree; inactive repeated-measure/FDR settings are not executed.
  function deriveGroupedAnovaRecipe({sheet,parameters,sourceTable,datasetIds}){
    const c=parameters?.content;
    const post=c?.postTests, tests=post?.pairwiseTests, pair=tests?.pairwiseDesign;
    const mc=tests?.multipleComparisons, stat=mc?.statistical;
    const only=(value,keys)=>value && typeof value==='object' && !Array.isArray(value)
      && Object.keys(value).every(key=>keys.includes(key));
    const disabled=(value,keys)=>only(value,keys)&&Object.values(value).every(x=>x===false);
    if(parameters?.$id!=='analyses/two_way_anova/parameters.schema.json'
      || sourceTable?.format!=='grouped' || sourceTable.summaryLayout==='column'
      || !sheet.isAllDataAnalyzed || datasetIds.length!==2
      || datasetIds.length!==sourceTable.datasetIds.length
      || datasetIds.some((id,i)=>id!==sourceTable.datasetIds[i])
      || !only(c,['experimentalDesign','factorNames','repeatedMeasures','postTests','residuals','report','options','output'])
      || !['ORDINARY_ANOVA','REPEATED_MEASURES_BY_ROWS'].includes(c.experimentalDesign)
      || !only(c.options,['includeInteractionTerm']) || c.options.includeInteractionTerm!==true
      || !only(c.factorNames,['rowFactor','colFactor','matchedFactor'])
      || !only(c.repeatedMeasures,['method','assumeSphericity','removeNonPositiveRandomEffects','useInitialValuesFromGLM'])
      || !['GLM','OPTIONAL','REML'].includes(c.repeatedMeasures.method)
      || !only(c.residuals,['diagnostics','graphs'])
      || !disabled(c.residuals.diagnostics,['normalityTests','heteroscedasticityTests'])
      || !disabled(c.residuals.graphs,['residualsPlot','homoscedasticityPlot','qqPlot'])
      || !disabled(c.report,['means','goodnessOfFit','narrativeResults'])
      || !only(c.output,['significantDigitCount','pValueStyle'])
      || !only(c.output.pValueStyle,['type','decimalDigitCount'])
      || !only(post,['type','pairwiseTests']) || post.type!=='PAIRWISE_TESTS'
      || !only(tests,['meansDesignType','pairwiseDesign','multipleComparisons','graph','options'])
      || !only(pair,['type','controlID','selectedPairIDList']) || pair.type!=='ALL_VS_ALL'
      || !Array.isArray(pair.selectedPairIDList) || pair.selectedPairIDList.length
      || !disabled(tests.graph,['confidenceIntervals'])
      || !only(tests.options,['swapDirection']) || tests.options.swapDirection!==false
      || !only(mc,['type','statistical','fdr','noCorrection']) || mc.type!=='STATISTICAL'
      || !only(stat,['test','report','options'])
      || !only(stat.report,['adjustedPValues']) || stat.report.adjustedPValues!==true
      || !only(stat.options,['significanceLevel']) || stat.options.significanceLevel!==0.05) return null;
    // Prism columns become Graphitix groups, Prism rows become conditions.
    if(c.experimentalDesign==='REPEATED_MEASURES_BY_ROWS'){
      // Admit the witnessed old two-factor profile as an explicitly modernized
      // analysis, never as equivalent historical inference. NO_TEST in this
      // legacy STATISTICAL record is ambiguous; use conservative Holm rather
      // than infer a correction from cached native numerical results.
      if(sourceTable.dataFormat!=='y_replicates'
        || !['OPTIONAL','REML'].includes(c.repeatedMeasures.method)
        || c.repeatedMeasures.assumeSphericity!==false
        || c.repeatedMeasures.removeNonPositiveRandomEffects!==true
        || c.repeatedMeasures.useInitialValuesFromGLM!==true
        || tests.meansDesignType!=='COMPARE_CELLS_DIFFER_BY_ONE_FACTOR_SEPARATE_FAMILIES'
        || stat.test!=='NO_TEST')return null;
      return {groupedStats:{analysis:'mixedEffectsREMLPostHoc',comparisonScope:'simpleEffects',multiplicityFamily:'within-scope'},
        statsCorrection:'holm',statsCiLevel:0.95,statsPaired:false};
    }
    if(!['GLM','OPTIONAL'].includes(c.repeatedMeasures.method)
      || tests.meansDesignType!=='COMPARE_CELLS_BY_COLUMNS_WITHIN_ROWS_SINGLE_FAMILY'
      || stat.test!=='BONFERRONI_SIDAK')return null;
    return {groupedStats:{analysis:'twoWayAnovaPostHoc',comparisonScope:'groupsWithinCondition',multiplicityFamily:'global'},
      statsCorrection:'sidak',statsCiLevel:0.95,statsPaired:false};
  }

  const PARAMETER_TRANSLATORS = Object.freeze({
    DESCRIPTIVE_STATISTICS: {
      tableFormat: 'column', engine: 'dataViews', canConfigure: true,
      translate: deriveDescriptiveStatisticsRecipe
    },
    COLUMN_STATISTICS: {
      tableFormat:'column',engine:'dataViews',canConfigure:true,
      translate:deriveColumnStatisticsRecipe
    },
    ROW_STATISTICS: {
      tableFormat: 'grouped', engine: 'dataViews', canConfigure: true,
      translate: deriveRowStatisticsRecipe
    },
    T_TESTS_AND_NONPARAMETRIC: {
      tableFormat: 'column', engine: 'box', canConfigure: true,
      translate: native => deriveTwoSampleRecipe(native) || (isValidatedMannWhitneyDefinition(native) ? {
        statsTest: 'nonparametric', statsPaired: false, statsMode: 'all',
        statsRunOmnibus:false, statsRunPairwise:true, statsTrendTest:false, statsCiAlternative:null,
        statsNonParametricVariant: 'mannWhitney', statsAlternative: 'two-sided',
        statsResamplingMode: 'exact', statsOutlierMode: 'none',
        statsCorrection: 'none', statsCorrectionExplicit: true,
        statsPostHoc: 'standard', statsCiLevel: 0.95,
        statsAdvancedOpen: true
      } : null)
    },
    TWO_WAY_ANOVA: { tableFormat:'grouped',engine:'box',canConfigure:true,translate:deriveGroupedAnovaRecipe },
    ONE_WAY_ANOVA: {
      tableFormat:'column', engine:'box', canConfigure:true,
      translate:deriveOneWayAnalysisRecipe
    },
    ROC_CURVE: { tableFormat: 'column', engine: 'roc', canConfigure: false,
      translate: native => deriveRocSettings(native.sheet, native.parameters, native.datasetIds) },
    SURVIVAL: { tableFormat: 'survival', engine: 'survival', canConfigure: false,
      translate: native => deriveSurvivalSettings(native.sheet, native.parameters, native.datasetIds) },
    TRNSFORM: { tableFormat: 'xy', engine: 'dataTransforms', canConfigure: false,
      translate: native => deriveNativeTransformSettings(native.sheet, native.parameters,
        native.sourceTable, native.datasetIds) },
    NONLINEAR_REGRESSION: { tableFormat: 'xy', engine: 'regression', canConfigure: false,
      translate: native => deriveRegressionSettings(native.sheet, native.parameters, native.datasetIds) },
    SIMPLE_LINEAR_REGRESSION: { tableFormat: 'xy', engine: 'regression', canConfigure: false,
      translate: native => deriveSimpleLinearRegressionSettings(native.sheet, native.parameters, native.datasetIds) }
  });

  // The executable projection is explicitly parameter-only. Accepting arbitrary
  // preexisting descriptors without a whitelist would re-import cached results
  // when a legacy .graph session or caller passes an older Prism bridge.
  function parameterOnlyDescriptor(descriptor){
    if(!descriptor || typeof descriptor !== 'object') return null;
    return {
      uid: String(descriptor.uid || ''),
      sheet: cloneJson(descriptor.sheet || null),
      parameters: cloneJson(descriptor.parameters || null),
      inputSheets: Array.isArray(descriptor.inputSheets) ? descriptor.inputSheets.map(nativeId).filter(Boolean) : [],
      inputDatasets: Array.isArray(descriptor.inputDatasets) ? descriptor.inputDatasets.map(nativeId).filter(Boolean) : [],
      source: cloneJson(descriptor.source || null),
      // Source-table structure is metadata only, never observations or a
      // cached result. It allows a restored bridge to validate UUID binding.
      sourceTable: descriptor.sourceTable && typeof descriptor.sourceTable === 'object'
        ? { sheetId: nativeId(descriptor.sourceTable.sheetId),
            format: String(descriptor.sourceTable.format || ''),
            ...(descriptor.sourceTable.format === 'grouped' && descriptor.sourceTable.summaryLayout === 'column'
              && isEnteredMeanSource(descriptor.sourceTable) ? { summaryLayout: 'column' } : {}),
            ...(descriptor.sourceTable.dataFormat ? { dataFormat: String(descriptor.sourceTable.dataFormat) } : {}),
            ...(nativeId(descriptor.sourceTable.rowTitlesDataSet)
              ? { rowTitlesDataSet: nativeId(descriptor.sourceTable.rowTitlesDataSet) } : {}),
            ...(nativeId(descriptor.sourceTable.xDataSet) ? { xDataSet: nativeId(descriptor.sourceTable.xDataSet) } : {}),
            datasetIds: Array.isArray(descriptor.sourceTable.datasetIds)
              ? descriptor.sourceTable.datasetIds.map(nativeId) : [] }
        : null,
      resultViews: Array.isArray(descriptor.resultViews) ? descriptor.resultViews.map(view => ({
        uid: nativeId(view?.uid),
        locator: String(view?.locator || ''),
        dataSheet: nativeId(view?.dataSheet),
        dataSetIds: Array.isArray(view?.dataSetIds) ? view.dataSetIds.map(nativeId).filter(Boolean) : [],
        xDataSet: nativeId(view?.xDataSet)
      })) : []
    };
  }

  function isNativeAnalysisCalculated(value){
    const descriptor = value?.nativeDescriptor && typeof value.nativeDescriptor === 'object'
      ? value.nativeDescriptor : value;
    // Result-view references can exist before Prism has calculated the analysis.
    return descriptor?.sheet?.isCalculated === true;
  }

  // Native import may request an ordinary owner calculation only after
  // source/graph identity and mapped parameters have been established.
  function selectCalculatedNativeImportBridge(result, bridges, engine){
    const type = engine === 'roc' ? 'ROC_CURVE' : engine === 'survival' ? 'SURVIVAL' : null;
    if(!type || !result?.prismTableId) return null;
    const meta = result.prismMeta || {};
    const verified = meta.graphTypeSource === 'verified-native-' + engine + '-recomputed';
    const selectedIds = engine === 'survival' && meta.prismNativeSurvivalGraphPlan?.analysisId
      ? [meta.prismNativeSurvivalGraphPlan.analysisId] : meta.nativeAnalysisUids || [];
    if(verified && selectedIds.length !== 1) return null;
    const candidates = (bridges || []).filter(bridge =>
      bridge.analysisClass === type && bridge.settings?.test === engine
      && bridge.sourceSheetIds?.includes(result.prismTableId)
      && (!selectedIds.length || (selectedIds.length === 1 && bridge.analysisId === selectedIds[0])));
    if(candidates.length !== 1 || !isNativeAnalysisCalculated(candidates[0])) return null;
    if(!verified){
      // A raw source-only import must account for the entire exact input set.
      const ids = result.prismSourceBinding?.viewDatasetIds || result.prismSourceBinding?.datasetIds || [];
      const expected = candidates[0].datasetIds || [];
      if(!ids.length || ids.length !== expected.length
        || new Set(ids).size !== ids.length || expected.some(id => !ids.includes(id))) return null;
    }
    return candidates[0];
  }

  // This is transient import intent, not saved Prism results. Key by the
  // actual tab object so reuse of a tab ID cannot inherit another request.
  const nativeStatsImportRequests = new WeakMap();
  function nativeStatsImportTab(owner){
    return global.Main?.session?.workspaceState?.tabs?.find(tab => tab.id === owner?.tabId) || null;
  }

  function queueNativeStatsImport(owner, bridge){
    const tab = nativeStatsImportTab(owner);
    if(!tab) return false;
    nativeStatsImportRequests.delete(tab);
    if(!bridge || !isNativeAnalysisCalculated(bridge)) return false;
    const source = Shared.componentLifecycle.captureStatsRequestSource(owner, tab);
    if(!source) return false;
    nativeStatsImportRequests.set(tab, { ...source, analysisId: bridge.analysisId });
    return true;
  }

  function currentNativeStatsImport(owner){
    const tab = nativeStatsImportTab(owner);
    const request = tab && nativeStatsImportRequests.get(tab);
    if(!request) return null;
    const source = Shared.componentLifecycle.captureStatsRequestSource(owner, tab);
    if(!Shared.componentLifecycle.matchesStatsRequestSource(request, source)){
      nativeStatsImportRequests.delete(tab);
      return null;
    }
    return request;
  }

  function completeNativeStatsImport(request){
    if(request && nativeStatsImportRequests.get(request.tab) === request){
      nativeStatsImportRequests.delete(request.tab);
    }
  }

  // Batch pass-1 stat semantics are *proposals*, not executable import.
  // Native parameters remain authoritative in the descriptor. Every leaf is
  // classified so a batch review cannot silently discard unfamiliar options.
  // Keep this in the existing Prism analysis boundary; component state is not
  // modified until the separately validated owner translator accepts a profile.
  const NATIVE_STAT_DESIGNS = Object.freeze({
    ...TWO_SAMPLE_DESIGNS,
    MANN_WHITNEY_TEST: { statsTest: 'nonparametric', statsPaired: false, statsNonParametricVariant: 'mannWhitney' },
    ORDINARY_ANOVA: { statsTest: 'parametric', statsPaired: false, statsOmnibusParametricVariant: 'classic' },
    REPEATED_MEASURES_ANOVA: { statsTest: 'parametric', statsPaired: true, statsOmnibusParametricVariant: 'classic' },
    BROWN_FORSYTHE_ANOVA: { statsTest: 'parametric', statsPaired: false, statsOmnibusParametricVariant: 'brownForsythe' },
    KRUSKAL_WALLIS_TEST: { statsTest: 'nonparametric', statsPaired: false, statsNonParametricVariant: 'kruskalWallis' },
    FRIEDMAN_TEST: { statsTest: 'nonparametric', statsPaired: true, statsNonParametricVariant: 'friedman' }
  });

  const NATIVE_MULTIPLE_COMPARISONS = Object.freeze({
    TUKEY: { statsPostHoc: 'tukey' }, DUNNET: { statsPostHoc: 'dunnettTest' },
    GAMES_HOWELL: { statsPostHoc: 'gamesHowell' },
    TAMHANE_T2: { statsPostHoc: 'tamhaneT2' },
    DUNNET_T3: { statsPostHoc: 'dunnettT3Test' },
    BONFERRONI_DUNN: { statsCorrection: 'bonferroni' },
    BONFERRONI_SIDAK: { statsCorrection: 'sidak' },
    HOLM_SIDAK: { statsCorrection: 'holm-sidak' },
    DUNN: { statsPostHoc: 'dunn' },
    BENJAMINI_HOCHBERG: { statsCorrection: 'bh' },
    BENJAMINI_YEKUTIELI: { statsCorrection: 'by' }
  });

  function statisticalParameterLeaves(value, prefix = 'content', depth = 0){
    if(depth > 32) return [{ path: prefix, value: null, truncated: true }];
    if(value === null || typeof value !== 'object') return [{ path: prefix, value }];
    const keys = Object.keys(value);
    if(!keys.length) return [{ path: prefix, value }];
    return keys.flatMap(key => statisticalParameterLeaves(value[key],
      Array.isArray(value) ? `${prefix}[${key}]` : `${prefix}.${key}`, depth + 1));
  }

  // One atlas-wide sweep: captures options in their original form, projects
  // *candidate* owner controls only where an observed enum is known, and tags
  // everything else for pass 2. No candidate is applied to a session or used
  // for numerical execution. Known false flags are inactive, not lost.
  function inspectNativeStatParameters(input){
    const descriptor = input?.nativeDescriptor || input || {};
    const sheet = descriptor.sheet || {};
    const parameters = descriptor.parameters || {};
    const content = parameters.content || {};
    const analysisClass = String(sheet.analysisClass || input?.analysisClass || '');
    const relevant = ['T_TESTS_AND_NONPARAMETRIC', 'ONE_WAY_ANOVA'].includes(analysisClass);
    const schema = String(parameters.$id || '');
    const expectedSchema = analysisClass === 'T_TESTS_AND_NONPARAMETRIC'
      ? 'analyses/two_sample_tests/parameters.schema.json'
      : analysisClass === 'ONE_WAY_ANOVA'
        ? 'analyses/one_way_anova/parameters.schema.json' : '';
    const design = String(content.experimentalDesign || '');
    const settings = relevant && schema === expectedSchema
      && Object.prototype.hasOwnProperty.call(NATIVE_STAT_DESIGNS, design)
      ? { statsMode: 'all', statsCorrection: 'none', statsCorrectionExplicit: true,
          ...NATIVE_STAT_DESIGNS[design] } : null;
    const mapped = new Map();
    const blockers = [];
    const map = (path, target, reason = '') => mapped.set(path, { state: 'candidate', target, reason });
    const block = reason => { if(!blockers.includes(reason)) blockers.push(reason); };
    if(relevant && schema !== expectedSchema) block('unrecognized-parameter-schema');
    if(relevant && !settings) block('design-not-equivalent-to-current-box-engine');
    if(settings){
      map('content.experimentalDesign', 'Box test family/design');
      const options = content.options || {};
      if(analysisClass === 'T_TESTS_AND_NONPARAMETRIC'){
        if(options.pValueTailType === 'P_VALUE_TWO_TAILED'){
          settings.statsAlternative = 'two-sided';
          map('content.options.pValueTailType', 'statsAlternative');
        }else if(options.pValueTailType === 'P_VALUE_ONE_TAILED'){
          if(options.swapDirection === true
            && Object.prototype.hasOwnProperty.call(TWO_SAMPLE_DESIGNS, design)){
            // Verified against genuine native t/df/p/CI oracles. Prism keeps
            // a two-sided CI alongside the one-sided hypothesis p-value.
            settings.statsAlternative = 'greater';
            settings.statsCiAlternative = 'two-sided';
            map('content.options.pValueTailType', 'statsAlternative + statsCiAlternative');
          }else{
            block('one-tailed-direction-and-group-order-must-be-verified');
          }
        }else block('unrecognized-p-value-tail');
        if(options.swapDirection === false){
          map('content.options.swapDirection', 'native contrast order (unchanged)');
        }else if(options.swapDirection === true){
          if(Object.prototype.hasOwnProperty.call(TWO_SAMPLE_DESIGNS, design)){
            map('content.options.swapDirection', 'UUID-bound contrast order (reversed)');
          }else{
            block('native-swapped-contrast-order-not-bound-to-box');
          }
        }else block('missing-native-contrast-direction');
        // The native significance threshold is not necessarily a confidence
        // interval request. Do not infer statsCiLevel = 1 - native alpha.
        if(typeof options.significanceLevel === 'number'
          && options.significanceLevel > 0 && options.significanceLevel < 1){
          map('content.options.significanceLevel', 'native alpha (retained; not Box CI level)',
            'No equivalent owner threshold yet');
        }else block('unrecognized-native-significance-level');
        if(settings.statsPaired && !Object.prototype.hasOwnProperty.call(TWO_SAMPLE_DESIGNS, design))
          block('paired-row-identity-must-be-verified');
        if(design === 'WILCOXON_TEST') block('wilcoxon-exact-source-observation-eligibility-pending');
        if(design === 'KOLMOGOROV_SMIRNOV_TEST') block('ks-exact-source-observation-eligibility-pending');
        if(design === 'MANN_WHITNEY_TEST') block('mann-whitney-exact-asymptotic-selection-must-be-verified');
        if(design === 'RATIO_PAIRED_T_TEST') block('ratio-positive-paired-observations-must-be-verified');
      }else{
        const post = content.postTests || {};
        const pairwise = post.pairwiseTests || {};
        const comparison = pairwise.pairwiseDesign || {};
        const multiple = pairwise.multipleComparisons || {};
        const type = comparison.type;
        if(type === 'ALL_VS_ALL'){
          map('content.postTests.pairwiseTests.pairwiseDesign.type', 'statsMode');
        }else if(type === 'CONTROL_VS_ALL'){
          settings.statsMode = 'reference';
          map('content.postTests.pairwiseTests.pairwiseDesign.type', 'statsMode');
          const control = nativeId(comparison.controlID?.col);
          if(control){
            settings.referenceDatasetUid = control;
            map('content.postTests.pairwiseTests.pairwiseDesign.controlID.col.uid', 'referenceDatasetUid');
          }else block('control-dataset-uuid-missing');
          // Source UUID is intentionally not translated to statsRef until the
          // owner binds actual projected column identities.
          block('reference-uuid-must-be-bound-to-owner-column');
        }else block('unsupported-pairwise-scope');
        if(post.type === 'PAIRWISE_TESTS'){
          map('content.postTests.type', 'pairwise test family');
          const selector = multiple.type;
          const branch = selector === 'STATISTICAL' ? 'statistical'
            : selector === 'FDR' ? 'fdr'
              : selector === 'NO_CORRECTION' ? 'noCorrection' : null;
          const nativeMethod = branch === 'statistical' ? multiple.statistical?.test
            : branch === 'fdr' ? multiple.fdr?.test : null;
          const translated = branch === 'noCorrection' ? { statsCorrection: 'none' }
            : Object.prototype.hasOwnProperty.call(NATIVE_MULTIPLE_COMPARISONS, nativeMethod)
              ? NATIVE_MULTIPLE_COMPARISONS[nativeMethod] : null;
          if(translated){
            Object.assign(settings, translated);
            map('content.postTests.pairwiseTests.multipleComparisons.type',
              'pairwise correction family');
            if(nativeMethod) map(`content.postTests.pairwiseTests.multipleComparisons.${branch}.test`,
              Object.keys(translated)[0]);
          }else block('unrepresented-native-multiple-comparisons');
        }else if(post.type === 'NONE'){
          map('content.postTests.type', 'no post-hoc comparisons');
        }else block('unrepresented-post-test-scope');
        if(design === 'REPEATED_MEASURES_ANOVA'){
          const repeated=content.repeatedMeasures || {};
          if(repeated.method==='GLM' && typeof repeated.assumeSphericity==='boolean'){
            settings.statsSphericityCorrection=repeated.assumeSphericity
              ? 'uncorrected' : 'greenhouse-geisser';
            map('content.repeatedMeasures.method','univariate GLM (not REML)');
            map('content.repeatedMeasures.assumeSphericity','statsSphericityCorrection');
            if(repeated.assumeSphericity===false && type==='CONTROL_VS_ALL'
              && multiple.type==='STATISTICAL' && multiple.statistical?.test==='DUNNET'){
              settings.statsPostHoc='pairedDunnett';
              map('content.postTests.pairwiseTests.multipleComparisons.statistical.test',
                'statsPostHoc (paired differences)');
            }else{
              block('repeated-measures-pairwise-calibration-not-yet-verified');
            }
          }else{
            block('non-GLM-repeated-measures-method-not-equivalent-to-current-engine');
          }
        }
        if(design === 'BROWN_FORSYTHE_ANOVA'){
          if(type==='CONTROL_VS_ALL' && multiple.type==='STATISTICAL'
            && multiple.statistical?.test==='DUNNET_T3'){
            settings.statsPostHoc='dunnettT3Reference';
            map('content.postTests.pairwiseTests.multipleComparisons.statistical.test',
              'statsPostHoc (reference family only)');
          }else{
            block('brown-forsythe-posthoc-method-not-verified');
          }
        }
        if(design === 'FRIEDMAN_TEST') block('friedman-posthoc-and-tie-handling-need-parity');
      }
    }
    // A default/inactive option is still retained and classified; unknown
    // active options must be visible rather than silently treated as defaults.
    const entries = statisticalParameterLeaves(content).map(({path, value, truncated}) => {
      const direct = mapped.get(path);
      let state = direct?.state || 'review-required';
      let reason = direct?.reason || '';
      if(!direct && path.startsWith('content.output.')){
        state = 'presentation-only';
      }else if(!direct && path.startsWith('content.report.')){
        state = 'reporting-only';
      }else if(!direct && analysisClass === 'ONE_WAY_ANOVA'
        && path.startsWith('content.repeatedMeasures.')
        && design !== 'REPEATED_MEASURES_ANOVA'){
        state = 'inactive-native-branch';
      }else if(!direct && analysisClass === 'ONE_WAY_ANOVA'
        && path.startsWith('content.postTests.pairwiseTests.pairwiseDesign.controlID.col.')
        && path !== 'content.postTests.pairwiseTests.pairwiseDesign.controlID.col.uid'){
        state = 'source-label-metadata';
      }else if(!direct && analysisClass === 'ONE_WAY_ANOVA'
        && path.startsWith('content.postTests.pairwiseTests.multipleComparisons.')){
        const branch = path.split('.')[4];
        const selector = content.postTests?.pairwiseTests?.multipleComparisons?.type;
        const active = { statistical: 'STATISTICAL', fdr: 'FDR', noCorrection: 'NO_CORRECTION' }[branch];
        if(active && selector !== active) state = 'inactive-native-branch';
      }
      if(!direct && state === 'review-required' && value === false){
        state = 'inactive-native-option';
      }else if(!direct && state === 'review-required' && Array.isArray(value) && !value.length){
        state = 'inactive-native-option';
      }
      if(truncated) { state = 'review-required'; reason = 'maximum-recursion-depth'; }
      return { path, value, state, ...(direct?.target ? { target: direct.target } : {}),
        ...(reason ? { reason } : {}) };
    });
    const statuses = entries.reduce((counts, entry) => {
      counts[entry.state] = (counts[entry.state] || 0) + 1;
      return counts;
    }, {});
    return {
      analysisId: nativeId(descriptor.uid || sheet.uid || input?.id), analysisClass,
      parameterSchema: schema, experimentalDesign: design,
      // A plan is not an execution certificate, including for paths that are
      // already implemented separately by the strict translator.
      phase: 'candidate-not-executed',
      candidateSettings: settings, blockers, fieldCounts: statuses, fields: entries
    };
  }

  // This is the sole authority for translating a retained native recipe into
  // Graphitix settings, both on fresh import and after .graph recovery. A
  // persisted bridge's engine, settings and status are never trusted. This
  // checks source identity; the owning component must separately check live
  // observations/exclusions before running any statistical computation.
  function mapNativeAnalysisParameters(descriptor){
    const sheet = descriptor?.sheet;
    const parameters = descriptor?.parameters;
    const table = descriptor?.sourceTable;
    const sheetIds = (Array.isArray(descriptor?.inputSheets) ? descriptor.inputSheets : []).map(nativeId);
    const datasetIds = (Array.isArray(descriptor?.inputDatasets) ? descriptor.inputDatasets : []).map(nativeId);
    const declaredSheetIds = (Array.isArray(sheet?.inputSheets) ? sheet.inputSheets : []).map(nativeId);
    const declaredDatasetIds = (Array.isArray(sheet?.inputDataSets) ? sheet.inputDataSets : []).map(nativeId);
    const tableIds = (Array.isArray(table?.datasetIds) ? table.datasetIds : []).map(nativeId);
    const equalIds = (a, b) => a.length === b.length && a.every((id, i) => id && id === b[i]);
    const bound = !!sheet && !!parameters && !!table && sheetIds.length === 1
      && sheetIds[0] === nativeId(table.sheetId)
      && equalIds(sheetIds, declaredSheetIds)
      && datasetIds.length > 0 && equalIds(datasetIds, declaredDatasetIds)
      && tableIds.length > 0 && tableIds.every(Boolean)
      && new Set(tableIds).size === tableIds.length
      && new Set(datasetIds).size === datasetIds.length
      && datasetIds.every(id => tableIds.includes(id));
    if(!bound) return { engine: null, settings: null, status: 'unsupported',
      reason: 'native-source-binding-not-verified' };
    const adapter = PARAMETER_TRANSLATORS[sheet.analysisClass];
    const entered = Shared.prismSourceModel?.describeTableDataFormat?.(table.dataFormat)?.kind.startsWith('entered-')
      || ['y_sd','y_se','y_sd_n','y_se_n','y_high_low','y_plus_minus','y_cv','y_cv_n','y_error'].includes(table.dataFormat);
    // These are execution-domain constraints, not interpretations of the
    // native option fields. In particular a mapped regression definition is
    // useful provenance even when its estimator cannot run on this source.
    const inferentialBox = ['T_TESTS_AND_NONPARAMETRIC','ONE_WAY_ANOVA','TWO_WAY_ANOVA'].includes(sheet.analysisClass);
    const regression = ['SIMPLE_LINEAR_REGRESSION','NONLINEAR_REGRESSION'].includes(sheet.analysisClass);
    if(entered && !inferentialBox && !regression && sheet.analysisClass !== 'TRNSFORM'){
      return { engine:null, settings:null, status:'unsupported', reason:'entered-summary-analysis-requires-unavailable-observations-or-parameters' };
    }
    const settings = adapter && (table.format === adapter.tableFormat
      || (adapter.engine === 'box' && adapter.tableFormat === 'column' && isColumnAnalysisSource(table))
      || (adapter.engine === 'dataTransforms' && ['column', 'grouped'].includes(table.format)))
      ? adapter.translate({ sheet, parameters, sourceTable: table,
        datasetIds, sourceSheetIds: sheetIds }) : null;
    if(settings){
      const design = parameters.content?.experimentalDesign;
      const validSource = !inferentialBox || (entered
        ? isEnteredMeanSource(table) && ['UNPAIRED_T_TEST','WELCH_T_TEST','ORDINARY_ANOVA'].includes(design)
          // Prism omits observation-level residual variance diagnostics for entered
          // means even when the ordinary one-way ANOVA flag is enabled. The
          // existing summary engine likewise computes only moment-based inference.
          && (sheet.analysisClass === 'ONE_WAY_ANOVA'
            || parameters.content?.residuals?.diagnostics?.heteroscedasticityTests !== true)
        : sheet.analysisClass === 'TWO_WAY_ANOVA' ? table.dataFormat === 'y_replicates'
          : table.dataFormat === 'y_single');
      if(!validSource) return { engine:adapter.engine, settings, status:'unsupported',
        reason:'native-analysis-requires-a-different-source-representation' };
      const compatibilityWarning = settings.groupedStats?.analysis==='mixedEffectsREMLPostHoc'
        ? 'Prism analysis modernized: Graphitix uses REML with Kenward-Roger inference instead of the historical repeated-measures/GG settings. The legacy correction code is ambiguous; Holm replaces the original correction. P-values, confidence intervals and significance may differ. All results are recalculated from included observations.' : null;
      return { engine: adapter.engine, settings,
        ...(compatibilityWarning?{compatibilityWarning}:{}),
        // Mapped does not mean executed. The standard owner/component lifecycle
        // alone may compute results, and only from live Graphitix observations.
        status: adapter.canConfigure ? 'supported' : 'unsupported',
        reason: adapter.canConfigure ? '' : `${adapter.engine}-parameters-mapped; owner-recomputation-not-verified` };
    }
    return { engine: null, settings: null, status: 'unsupported',
      reason: 'native-analysis-options-or-engine-not-validated' };
  }

  function parameterOnlyDefinition(definition){
    if(!definition || typeof definition !== 'object') return null;
    const descriptor = parameterOnlyDescriptor(definition.nativeDescriptor);
    if(!descriptor) return null;
    const mapping = mapNativeAnalysisParameters(descriptor);
    return {
      id: String(descriptor.uid || definition.id || ''),
      title: String(descriptor.sheet?.title || definition.title || ''),
      analysisClass: String(descriptor.sheet?.analysisClass || ''),
      parameterSchema: String(descriptor.parameters?.$id || ''),
      experimentalDesign: String(descriptor.parameters?.content?.experimentalDesign || ''),
      sourceSheetIds: descriptor.inputSheets.slice(),
      datasetIds: descriptor.inputDatasets.slice(),
      // Physical projection indexes are owner-view state, not an authority
      // that can be restored from a native analysis definition.
      sourceColumnIndexes: [],
      nativeDescriptor: descriptor,
      ...mapping
    };
  }

  function parameterOnlyBridge(bridge){
    if(!bridge || typeof bridge !== 'object') return null;
    const definition = parameterOnlyDefinition({
      id: bridge.analysisId, nativeDescriptor: bridge.nativeDescriptor
    });
    if(!definition) return null;
    // A legacy signature is not proof of the current owner's source content.
    // The owning component computes its own data/settings signature.
    return buildNativeAnalysisBridge(definition);
  }

  function createNativeAnalysisBridge(definition){
    const verified = parameterOnlyDefinition(definition);
    return verified ? buildNativeAnalysisBridge(verified) : null;
  }

  function buildNativeAnalysisBridge(definition){
    const descriptor = definition.nativeDescriptor;
    // Verifying a native recipe is not sufficient to certify execution. The
    // Box import separately checks ties, missing values, exclusions and sample
    // size before selecting its exact Mann–Whitney engine. A source-independent
    // descriptor cannot claim that those checks (or a computation) occurred.
    const mapped = !!definition.settings;
    return {
      version: 2,
      analysisId: String(definition.id || descriptor.uid || ''),
      nativeUid: String(descriptor.uid || definition.id || ''),
      analysisClass: String(definition.analysisClass || descriptor.sheet?.analysisClass || ''),
      nativeDescriptor: descriptor,
      source: cloneJson(descriptor.source || null),
      status: mapped ? 'parameter-mapped-not-executable' : 'unsupported',
      reason: String(definition.reason || (mapped
        ? 'owner-source-input-and-recomputation-not-yet-verified'
        : 'exact-engine-or-parameters-unsupported')),
      engine: definition.engine || null,
      sourceSheetIds: Array.isArray(definition.sourceSheetIds) ? definition.sourceSheetIds.slice() : [],
      datasetIds: Array.isArray(definition.datasetIds) ? definition.datasetIds.slice() : [],
      settings: cloneJson(definition.settings || null),
      // Only result-sheet identities survive for graph/source lineage.
      resultViews: descriptor.resultViews
    };
  }

  // This is an edit-intent identity, not a second scientific recipe or
  // write authorization. Ordinary owner controls remain canonical; native
  // descriptors remain the immutable imported baseline.
  function normalizeAnalysisEditIntent(intent, bridge){
    if(intent?.schemaVersion !== 1 || typeof intent.analysisId !== 'string'
      || !intent.analysisId || bridge?.status !== 'parameter-mapped-not-executable'
      || intent.analysisId !== bridge.analysisId || intent.analysisId !== bridge.nativeUid) return null;
    return {schemaVersion:1,analysisId:intent.analysisId};
  }

  function summarizeNativeAnalysis(definition){
    if(!definition || typeof definition !== 'object') return null;
    const safe = parameterOnlyDefinition(definition);
    const descriptor = safe?.nativeDescriptor || parameterOnlyDescriptor(definition.nativeDescriptor || definition) || {};
    return {
      id: String(definition.id || descriptor.uid || ''),
      title: String(definition.title || descriptor.sheet?.title || ''),
      analysisClass: String(definition.analysisClass || descriptor.sheet?.analysisClass || ''),
      parameterSchema: String(definition.parameterSchema || descriptor.parameters?.$id || ''),
      status: safe?.status || 'unsupported',
      engine: safe?.engine || null,
      reason: safe?.reason || 'native-analysis-definition-not-verified',
      sourceSheetIds: safe?.sourceSheetIds || [],
      datasetIds: safe?.datasetIds || [],
      source: cloneJson(descriptor.source || null),
      settings: cloneJson(safe?.settings || null),
      ...(safe?.compatibilityWarning?{compatibilityWarning:safe.compatibilityWarning}:{}),
      parameterFieldCount: countParameterFields(descriptor.parameters?.content ?? descriptor.parameters ?? {}),
      resultFieldCount: 0, resultValueFieldCount: 0, resultViewCount: descriptor.resultViews?.length || 0,
      resultViewDataCount: 0, nativeResultStatus: 'not-imported',
      resultViewIds: (descriptor.resultViews || []).map(view => view.uid).filter(Boolean)
    };
  }

  function matchesNativeSource(definition, options = {}){
    // A graph may display only one of several input datasets. Partial overlap
    // is provenance, not permission to project the complete analysis recipe
    // onto that graph owner's data. Leave unprojectable definitions available
    // through the document-wide native analysis index.
    if(definition?.reason === 'projected-source-datasets-do-not-match') return false;
    const sourceSheetId = nativeId(options.sourceSheetId);
    const nativeSheetIds = Array.isArray(definition?.sourceSheetIds)
      ? definition.sourceSheetIds.map(nativeId) : [];
    const nativeDataIds = Array.isArray(definition?.datasetIds)
      ? definition.datasetIds.map(nativeId) : [];
    const dataIds = Array.isArray(options.sourceDatasetIds)
      ? options.sourceDatasetIds.map(nativeId).filter(Boolean) : [];
    const requestedDataIds = new Set(dataIds);
    if(!sourceSheetId && !dataIds.length) return true;
    const completeDatasetMatch = dataIds.length > 0 && nativeDataIds.length > 0
      && nativeDataIds.every(id => id && requestedDataIds.has(id));
    const sourceSheetMatch = !!sourceSheetId && nativeSheetIds.includes(sourceSheetId);
    // When the importer supplies source IDs, they must all be available even
    // if its sheet ID matches. When only a sheet ID is known, keep the
    // parameter-only association without claiming executable data binding.
    return dataIds.length > 0 ? completeDatasetMatch : sourceSheetMatch;
  }

  function createNativeAnalysisBridges(definitions, options = {}){
    const allowedClasses = Array.isArray(options.analysisClasses)
      ? new Set(options.analysisClasses.map(String)) : null;
    return (Array.isArray(definitions) ? definitions : [])
      .filter(definition => (!allowedClasses || allowedClasses.has(String(definition?.analysisClass || '')))
        && matchesNativeSource(definition, options))
      .map(createNativeAnalysisBridge)
      .filter(Boolean);
  }

  // A regression definition may configure the ordinary graph controls only
  // when its complete active native option set has an established equivalent.
  // The 4PL fixture requests profile-likelihood confidence intervals and
  // Prism-specific optimizer controls, so it is *not* eligible for automatic
  // configuration. This is deliberately narrower than the descriptive mapping.
  function regressionControlsForBridges(bridges){
    if(!Array.isArray(bridges) || bridges.length !== 1) return null;
    const bridge = parameterOnlyBridge(bridges[0]);
    if(bridge?.analysisClass !== 'SIMPLE_LINEAR_REGRESSION'
      || bridge?.settings?.modelId !== 'linear') return null;
    const descriptor = bridge.nativeDescriptor;
    const content = descriptor.parameters?.content || {};
    const data = content.data || {};
    const model = content.model || {};
    const calc = content.calc || {};
    const graph = content.graph || {};
    const range = graph.regressionLineRange || {};
    const bands = graph.regressionLineBands || {};
    const onlyKeys = (value, keys) => value && typeof value === 'object'
      && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key));
    const isAutoBound = bound => bound?.isAuto === true
      && onlyKeys(bound, ['isAuto', 'value']);
    if(descriptor.sheet?.isAllDataAnalyzed !== true
      || descriptor.sourceTable?.dataFormat !== 'y_single'
      || !descriptor.sourceTable?.xDataSet
      || descriptor.sourceTable.xDataSet === descriptor.inputDatasets[0]
      || descriptor.inputDatasets.length !== 1
      || descriptor.sourceTable.datasetIds.length !== 1
      || !onlyKeys(content, ['data', 'model', 'calc', 'graph'])
      || !onlyKeys(data, ['handleReplicatesAs'])
      || data.handleReplicatesAs !== 'AVERAGE'
      || !onlyKeys(model, ['constrainLineToFixedPoint', 'fixedPoint'])
      || model.constrainLineToFixedPoint !== false
      || !onlyKeys(calc, ['interpolation', 'modelComparisonTest',
        'departureFromLinearityTest', 'xCI', 'yCI'])
      || calc.interpolation !== false || calc.modelComparisonTest !== false
      || calc.departureFromLinearityTest !== false
      || (calc.xCI != null && calc.xCI !== false)
      || (calc.yCI != null && calc.yCI !== false)
      || !onlyKeys(graph, ['residualPlot', 'regressionLineRange',
        'regressionLineBands'])
      || graph.residualPlot !== false
      || !onlyKeys(range, ['minX', 'maxX'])
      || !isAutoBound(range.minX) || !isAutoBound(range.maxX)
      || !onlyKeys(bands, ['type', 'level'])
      || bands.type !== 'NONE') return null;
    return { regressionMode: 'linear', fitMethod: 'ols' };
  }

  // Project original native XY cells into analysis inputs and row-level units.
  // This is a source contract, NOT a statistical pairing claim: a Prism row
  // aligns measurements physically, but does not identify a biological subject.
  // Normal import execution requires an exact owner view. Explicit read-only
  // projectionOnly callers may inspect a selected dataset within a wider view.
  function resolveNativeXYOwnerObservations(bridge, options = {}){
    const descriptor = bridge?.nativeDescriptor;
    const source = descriptor?.sourceTable;
    const binding = options.sourceBinding;
    const rows = options.rows;
    const datasetIds = (descriptor?.inputDatasets || []).map(nativeId);
    const sourceIds = (source?.datasetIds || []).map(nativeId);
    const viewIds = (binding?.viewDatasetIds || []).map(nativeId);
    const xId = nativeId(source?.xDataSet);
    const component = String(options.component || '');
    const columns = binding?.sourceCellMap?.sourceColumns;
    const sameIds = (left, right) => left.length === right.length
      && left.every(id => id && right.includes(id))
      && new Set(left).size === left.length && new Set(right).size === right.length;
    const ownerComplete = sameIds(datasetIds, viewIds);
    const readOnlySubset = options.projectionOnly === true
      && datasetIds.length > 0 && datasetIds.every(id => viewIds.includes(id))
      && viewIds.every(id => sourceIds.includes(id))
      && new Set(viewIds).size === viewIds.length;
    // Only an explicitly validated multi-series batch may project a single
    // Y analysis into an owning view containing *all* its native source Y
    // datasets. This is not a permission for standalone/import callers to
    // apply a partial recipe to a larger graph.
    const ownedSubset = options.allowOwnedSubsetExecution === true
      && options.projectionOnly !== true
      && datasetIds.length === 1
      && sameIds(sourceIds, viewIds)
      && datasetIds.every(id => viewIds.includes(id));
    if(!descriptor || descriptor.sheet?.isAllDataAnalyzed !== true
      || !datasetIds.length || !sourceIds.length || sourceIds.some(id => !id)
      || sourceIds.length !== new Set(sourceIds).size
      || !datasetIds.every(id => id && sourceIds.includes(id))
      || (!ownerComplete && !readOnlySubset && !ownedSubset)
      || !Array.isArray(descriptor.inputSheets) || descriptor.inputSheets.length !== 1
      || nativeId(descriptor.inputSheets[0]) !== nativeId(source?.sheetId)
      || !Array.isArray(descriptor.sheet?.inputSheets) || descriptor.sheet.inputSheets.length !== 1
      || nativeId(descriptor.sheet.inputSheets[0]) !== nativeId(source?.sheetId)
      || !sameIds((descriptor.sheet?.inputDataSets || []).map(nativeId), datasetIds)
      || source?.format !== 'xy' || !source.sheetId || !xId || datasetIds.includes(xId)
      || !binding || nativeId(binding.dataSheetId) !== nativeId(source.sheetId)
      || nativeId(binding.xDatasetId) !== xId || binding.tableType !== 'xy'
      || !Array.isArray(columns) || !Array.isArray(rows) || rows.length < 4
      || !Array.isArray(rows[0]) || !['scatter', 'line'].includes(component)
      || !['y_single', 'y_replicates'].includes(source.dataFormat)) return null;

    // Native exclusions have no validated per-analysis runtime mask yet.
    // Never include an excluded observation by silently dropping the flag.
    const exclusions = options.exclusions;
    if(exclusions && (['rows','cols','cells'].some(key =>
      Array.isArray(exclusions[key]) && exclusions[key].length)
      || (Array.isArray(exclusions) && exclusions.length))) return null;
    const xColumns = columns.filter(col => col.role === 'x' && nativeId(col.datasetUid) === xId);
    if(xColumns.length !== 1) return null;
    const mappedCells = binding.sourceCellMap?.sourceCells;
    const mappedRow = Array.isArray(mappedCells?.[1]) ? mappedCells[1] : null;
    if(!mappedRow) return null;
    const findViewColumn = nativeColumn => mappedRow.findIndex(cell =>
      cell?.role === nativeColumn.role
      && nativeId(cell.datasetUid) === nativeId(nativeColumn.datasetUid)
      && Number(cell.subcolumnIndex) === Number(nativeColumn.subcolumnIndex));

    // When *all* native datasets are visible, validate them all and provide
    // source-wide complete-case masks. Otherwise complete-source status is
    // unknown, even if all of this analysis's selected Y cells are present.
    const fullSourceView = sameIds(sourceIds, viewIds);
    const projectedIds = fullSourceView ? sourceIds : datasetIds;
    const projectedGroups = projectedIds.map(id => ({
      datasetId: id,
      columns: columns.filter(col => col.role === 'y' && nativeId(col.datasetUid) === id)
    }));
    if(projectedGroups.some(group => !group.columns.length
      || (source.dataFormat === 'y_single' && group.columns.length !== 1)
      || new Set(group.columns.map(col => Number(col.subcolumnIndex))).size !== group.columns.length)) return null;
    const selected = [xColumns[0], ...projectedGroups.flatMap(group => group.columns)];
    const indexes = selected.map(findViewColumn);
    if(indexes.some(index => !Number.isInteger(index) || index < 0 || index >= rows[0].length)
      || new Set(indexes).size !== indexes.length
      || (component === 'line' && indexes.some((index, position) => index !== position))
      || selected.some(col => Array.isArray(col.flagsByRow)
        && col.flagsByRow.some(flags => Array.isArray(flags)
          && flags.some(flag => /EXCLUD|OMIT/i.test(flag))))) return null;

    const groupById = new Map(datasetIds.map(datasetId => [datasetId, {
      datasetId, observations: [], completeNativeRowIndexes: []
    }]));
    // Statistical planners need only the compact per-dataset observations and
    // complete-case indexes. Materialize the richer row catalogue only for
    // explicit source inspection; large XY files must not duplicate every
    // source cell just to calculate OLS or correlation.
    const rowUnits = options.includeRowUnits === false ? null : [];
    const completeProjectedRowIndexes = [];
    const completeNativeRowIndexes = [];
    const completeSourceRowIndexes = fullSourceView ? [] : null;
    const seenNativeRows = new Set();
    const sourceRows = binding.sourceCellMap?.dataRows;
    for(let rowIndex = 1; rowIndex < rows.length; rowIndex++){
      const row = rows[rowIndex];
      if(!Array.isArray(row)) return null;
      const x = numericObservation(row[indexes[0]]);
      const values = indexes.slice(1).map(index => numericObservation(row[index]));
      // Graphitix appends blank editing rows. These are not original units.
      if(x === null && values.every(y => y === null)) continue;
      if((x !== null && !Number.isFinite(x))
        || values.some(y => y !== null && !Number.isFinite(y))) return null;

      const cells = mappedCells[rowIndex];
      const selectedCells = indexes.map(index => cells?.[index]);
      const nativeRow = selectedCells[0]?.row;
      if(!Number.isInteger(nativeRow) || nativeRow < 0
        || seenNativeRows.has(nativeRow)
        || (Array.isArray(sourceRows)
          && sourceRows[rowIndex - 1]?.sourceRow !== nativeRow)
        || selectedCells.some((cell, position) => !cell
          || cell.role !== selected[position].role
          || nativeId(cell.datasetUid) !== nativeId(selected[position].datasetUid)
          || Number(cell.subcolumnIndex) !== Number(selected[position].subcolumnIndex)
          || cell.row !== nativeRow
          || (Array.isArray(cell.flags) && cell.flags.some(flag => /EXCLUD|OMIT/i.test(flag))))) return null;
      seenNativeRows.add(nativeRow);

      let cursor = 0;
      const datasets = Object.create(null);
      for(const group of projectedGroups){
        const entries = group.columns.map(col => ({
          replicateIndex: Number(col.subcolumnIndex), value: values[cursor++]
        }));
        datasets[group.datasetId] = entries;
        const target = groupById.get(group.datasetId);
        if(!target || x === null) continue;
        if(entries.every(entry => entry.value !== null)){
          target.completeNativeRowIndexes.push(nativeRow);
        }
        for(const entry of entries){
          if(entry.value !== null) target.observations.push({
            x, y: entry.value, rowIndex, sourceRowIndex: nativeRow,
            replicateIndex: entry.replicateIndex
          });
        }
      }
      const inputComplete = x !== null && datasetIds.every(id =>
        datasets[id]?.every(entry => entry.value !== null));
      const sourceComplete = fullSourceView
        ? x !== null && sourceIds.every(id =>
          datasets[id]?.every(entry => entry.value !== null)) : null;
      if(rowUnits) rowUnits.push({ sourceRowIndex: nativeRow, rowIndex, x, datasets,
        inputComplete, sourceComplete });
      if(inputComplete){
        completeProjectedRowIndexes.push(rowIndex);
        completeNativeRowIndexes.push(nativeRow);
      }
      if(sourceComplete) completeSourceRowIndexes.push(rowIndex);
    }
    const observationGroups = datasetIds.map(id => {
      const group = groupById.get(id);
      return { datasetId: id, observations: group.observations,
        observationCount: group.observations.length,
        completeNativeRowIndexes: group.completeNativeRowIndexes };
    });
    return {
      version: 1, unitContractVersion: 1, descriptor, source, xId,
      datasetIds, sourceDatasetIds: sourceIds, observationGroups,
      ...(rowUnits ? { rowUnits } : {}),
      completeProjectedRowIndexes, completeNativeRowIndexes,
      completeSourceRowIndexes,
      // Explicitly no biological subject identity, even for aligned rows.
      subjectIdentity: null,
      experimentalUnit: source.dataFormat === 'y_replicates'
        ? 'individual-replicates-unpaired-until-validated' : 'individual-xy-pairs',
      ...(datasetIds.length === 1 ? {
        datasetId: datasetIds[0],
        points: observationGroups[0].observations.map(({ x, y }) => ({ x, y }))
      } : {})
    };
  }

  function resolveNativeXYOwnerMoments(bridge, options){
    const descriptor = bridge?.nativeDescriptor;
    const source = descriptor?.sourceTable;
    const projection = normalizeIndependentAnalysisSource(options.analysisSource);
    const snapshot = options.summarySnapshot;
    const ids = descriptor?.inputDatasets || [];
    if(!projection || !snapshot || !descriptor?.sheet?.isAllDataAnalyzed
      || source?.format !== 'xy' || !isEnteredMeanSource(source)
      || !Shared.summaryData?.supportsXYMeanRegression(options.component,snapshot.schema)
      || source.dataFormat !== (snapshot.schema.format.uncertainty==='sd'?'y_sd_n':'y_se_n')
      || projection.sheetId !== source.sheetId || projection.xDatasetId !== source.xDataSet
      || projection.datasetIds.length !== snapshot.schema.datasets
      || projection.datasetIds.some(id=>!source.datasetIds.includes(id))
      || !ids.length || ids.some(id=>!projection.datasetIds.includes(id))) return null;
    const complete = ids.length===projection.datasetIds.length;
    const ownedSubset = options.allowOwnedSubsetExecution===true && ids.length===1
      && source.datasetIds.length===projection.datasetIds.length;
    if(!complete && !ownedSubset) return null;
    const input = Shared.summaryData.xyMeanInput(snapshot,options.component);
    // The shared XY reader reports invalid included records per series,
    // not through a global success flag. These native recipes use individual
    // observations, so a valid mean without its required moments is not enough.
    const observationGroups=[];
    for(const datasetId of ids){
      const series=input.series[projection.datasetIds.indexOf(datasetId)];
      if(!series||series.invalidRows.length||!series.points.length) return null;
      if(series.points.some(({moments})=>!Number.isSafeInteger(moments.n)||moments.n<1
        ||!Number.isFinite(moments.M2)||moments.M2<0||(moments.n===1&&moments.M2!==0))) return null;
      const observationCount=series.points.reduce((total,point)=>total+point.moments.n,0);
      if(!Number.isSafeInteger(observationCount)) return null;
      observationGroups.push({datasetId,observations:series.points,observationCount});
    }
    return {descriptor,source,xId:projection.xDatasetId,datasetIds:ids.slice(),observationGroups,
      experimentalUnit:'entered-summary-moments-v1',
      ...(ids.length===1 ? {datasetId:ids[0],points:observationGroups[0].observations} : {})};
  }

  function planNativeXYConcentration4PL(bridges, options = {}){
    if(options.component !== 'scatter' || options.projectionOnly === true
      || !Array.isArray(bridges) || bridges.length !== 1) return null;
    const bridge = parameterOnlyBridge(bridges[0]);
    if(bridge?.analysisClass !== 'NONLINEAR_REGRESSION' || bridge.settings?.modelId !== 'doseResponse4pl') return null;
    const entered = !!options.summarySnapshot;
    const bound = entered ? resolveNativeXYOwnerMoments(bridge, options)
      : resolveNativeXYOwnerObservations(bridge, {...options, includeRowUnits:false});
    if(!bound || (!entered && bound.source.dataFormat !== 'y_replicates')) return null;
    const {descriptor, datasetIds, xId, observationGroups} = bound;
    const profile = readNativeConcentration4PLProfile(descriptor.parameters, datasetIds);
    if(!profile) return null;
    const content = descriptor.parameters.content;
    // These optional native reports are not part of this verified independent
    // nonlinear profile. Never silently replace requested diagnostics.
    const diagnostics = content.diagnostics || {};
    if(content.summaryTable?.enabled === true
      || Object.entries(diagnostics).some(([key,value]) => value === true && !['r2','lfv','syx'].includes(key))) return null;
    if(observationGroups.some(group => group.observationCount <= 4
      || new Set(group.observations.map(point => point.x)).size < 5
      || group.observations.some(point => !Number.isFinite(point.x) || point.x < 0))) return null;
    return {
      analysisId: bridge.analysisId, confidenceLevel: profile.confidenceLevel,
      controls: { regressionMode:'doseResponse4pl', fitMethod:'ols', doseResponseXScale:'raw-concentration',
        parameterConfidenceMethod:'profile-likelihood', showCI:profile.bandType === 'CONFIDENCE',
        showPI:profile.bandType === 'PREDICTION' },
      sourceDatasetIds: datasetIds.slice(), sourceXDatasetId:xId,
      observationCount: observationGroups.reduce((total,group)=>total+group.observationCount,0),
      coverage:'core-fit-only'
    };
  }

  // The strict OLS recipe is shared by import execution and native
  // result-cache invalidation. Source/plot ownership is proved separately.
  function decodeNativeLinearOptions(parameters, dataFormat, entered = false){
    const content = parameters?.content;
    const data = content?.data;
    const replicated = !entered && dataFormat === 'y_replicates';
    const model = content?.model;
    const calc = content?.calc;
    const graph = content?.graph;
    const range = graph?.regressionLineRange;
    const bands = graph?.regressionLineBands;
    const onlyKeys = (value, keys) => value && typeof value === 'object'
      && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key));
    const autoBound = bound => bound?.isAuto === true
      && onlyKeys(bound, ['isAuto', 'value']);
    const auxiliary = (value, key) => value == null || value === false
      || (onlyKeys(value, ['enabled', key])
        && typeof value.enabled === 'boolean'
        && (value[key] == null || Number.isFinite(Number(value[key]))));
    if(parameters?.$id !== 'analyses/simple_linear_regression/parameters.schema.json'
      || !((dataFormat === 'y_single' && data?.handleReplicatesAs === 'AVERAGE')
        || (replicated && ['AVERAGE','INDIVIDUAL'].includes(data?.handleReplicatesAs))
        || (entered && data?.handleReplicatesAs === 'INDIVIDUAL'))
      || !onlyKeys(content, ['data', 'model', 'calc', 'graph', 'output'])
      || !onlyKeys(data, ['handleReplicatesAs'])
      || !onlyKeys(model, ['constrainLineToFixedPoint', 'fixedPoint'])
      || model.constrainLineToFixedPoint !== false
      || (model.fixedPoint != null && (!onlyKeys(model.fixedPoint, ['x', 'y'])
        || !Number.isFinite(Number(model.fixedPoint.x))
        || !Number.isFinite(Number(model.fixedPoint.y))))
      || !onlyKeys(calc, ['interpolation', 'modelComparisonTest',
        'departureFromLinearityTest', 'xCI', 'yCI'])
      || typeof calc.interpolation !== 'boolean' || calc.modelComparisonTest !== false
      || calc.departureFromLinearityTest !== false
      || !auxiliary(calc.xCI, 'y') || !auxiliary(calc.yCI, 'x')
      || !onlyKeys(graph, ['residualPlot', 'regressionLineRange', 'regressionLineBands'])
      || graph.residualPlot !== false
      || !onlyKeys(range, ['minX', 'maxX'])
      || !autoBound(range.minX) || !autoBound(range.maxX)
      || !onlyKeys(bands, ['type', 'level']) || !['NONE','CONFIDENCE','PREDICTION'].includes(bands.type)
      // Native reference recalculation establishes that a 90% confidence
      // band leaves the coefficient intervals at 95%. Other non-default
      // band levels/types remain unqualified; this is not write authority.
      || !(bands.level === 95 || (bands.type === 'CONFIDENCE' && bands.level === 90))
      || (content.output != null && !onlyKeys(content.output, ['significantDigitCount', 'pValueStyle']))) return null;
    const deferredNativeOutputs = [
      ...(calc.interpolation === true ? ['linear-interpolation-report'] : []),
      ...(calc.xCI?.enabled === true ? ['inverse-X-confidence-interval'] : []),
      ...(calc.yCI?.enabled === true ? ['prediction-at-X-confidence-interval'] : [])
    ];
    return {
      observationUnit: replicated ? (data.handleReplicatesAs === 'AVERAGE' ? 'mean' : 'individual') : null,
      confidenceLevel: 95,
      controls: { regressionMode: 'linear', fitMethod: 'ols',
        ...(bands.type==='CONFIDENCE' ? {showCI:true,curveConfidenceLevel:bands.level}
          : bands.type==='PREDICTION' ? {showPI:true,curveConfidenceLevel:bands.level} : {}) },
      deferredNativeOutputs
    };
  }

  // Import-only qualification. The core decoder and native cache/write
  // contracts remain unchanged. Translate the independently verified modern
  // single-response profile into the ordinary owner report preferences.
  function planNativeLinearPredictionImport(bound, recipe){
    const {descriptor,source,datasetIds,sourceDatasetIds,observationGroups,rowUnits}=bound;
    const calc=descriptor.parameters.content.calc;
    if(source.dataFormat!=='y_single'||datasetIds.length!==1||sourceDatasetIds.length!==1
      ||!source.rowTitlesDataSet||!Array.isArray(rowUnits)
      ||descriptor.source?.parameters!=='analyses/'+descriptor.uid+'/parameters.json'
      ||recipe.controls.showCI||recipe.controls.showPI
      ||!Shared.regressionTools?.normalizeXYPredictionSettings
      ||!recipe.deferredNativeOutputs.length) return null;
    // Out-of-support native extrapolation has not been qualified. Preserve
    // ordinary Graphitix domain protection; never silently opt into it.
    const points=observationGroups[0].observations;
    let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
    for(const {x,y} of points){
      minX=Math.min(minX,x);maxX=Math.max(maxX,x);
      minY=Math.min(minY,y);maxY=Math.max(maxY,y);
    }
    const inRange=(value,min,max)=>Number.isFinite(value)&&value>=min&&value<=max;
    if((calc.yCI?.enabled===true&&!inRange(calc.yCI.x,minX,maxX))
      ||(calc.xCI?.enabled===true&&!inRange(calc.xCI.y,minY,maxY))) return null;
    if(calc.interpolation===true&&rowUnits.some(row=>{
      const y=row.datasets[datasetIds[0]][0].value;
      return (row.x===null&&y!==null&&!inRange(y,minY,maxY))
        ||(y===null&&row.x!==null&&!inRange(row.x,minX,maxX));
    })) return null;
    const targets=[];
    if(calc.yCI?.enabled===true) targets.push({id:'native-linear-forward',direction:'forward',target:calc.yCI.x});
    if(calc.xCI?.enabled===true) targets.push({id:'native-linear-inverse',direction:'inverse',target:calc.xCI.y});
    return Shared.regressionTools.normalizeXYPredictionSettings({
      enabled:true,includeUnknowns:calc.interpolation===true,targets,
      forwardInterval:calc.yCI?.enabled===true?'mean':'none',
      inverseInterval:calc.xCI?.enabled===true?'mean':'none',
      ...(calc.interpolation===true?{unknownForwardInterval:'none',unknownInverseInterval:'none'}:{}),
      confidenceLevel:95,allowExtrapolation:false
    });
  }

  // A parameter inverse is not a native archive transaction. Qualify the
  // ordinary report recipe against the same physical observations on both
  // sides. Result topology and writer ownership require separate proof.
  function planNativeLinearPredictionParameterEdit(bridges,options,targetSettings){
    const normalize=Shared.regressionTools?.normalizeXYPredictionSettings;
    if(!normalize||options?.projectionOnly||options?.summarySnapshot
      ||!Array.isArray(bridges)||bridges.length!==1) return null;
    const origin=planNativeXYLinearRegression(bridges,{...options,predictionReportImport:true});
    const bridge=parameterOnlyBridge(bridges[0]);
    if(!origin?.predictionSettings||origin.deferredNativeOutputs.length
      ||!isNativeAnalysisCalculated(bridge)) return null;
    let target;
    try{target=normalize(targetSettings);}
    catch(error){if(error instanceof TypeError)return null;throw error;}
    // Existing unknown tables must remain intact. Topology changes need
    // their own native metadata transaction. No arbitrary output options,
    // extrapolation, confidence levels or extra targets are representable.
    if(!target.enabled||target.includeUnknowns!==origin.predictionSettings.includeUnknowns
      ||target.datasetIds!==null||target.confidenceLevel!==95||target.allowExtrapolation
      ||(target.includeUnknowns&&((target.unknownForwardInterval??target.forwardInterval)!=='none'
        ||(target.unknownInverseInterval??target.inverseInterval)!=='none'))) return null;
    const parameters=cloneJson(bridge.nativeDescriptor.parameters);
    const calc=parameters.content.calc;
    for(const [direction,interval,key,valueKey] of [
      ['forward',target.forwardInterval,'yCI','x'],['inverse',target.inverseInterval,'xCI','y']
    ]){
      const requests=target.targets.filter(item=>item.direction===direction);
      if(requests.length>1||requests.some(item=>item.newObservationCount!==1)
        ||interval!==(requests.length?'mean':'none'))return null;
      if(requests.length)calc[key]={enabled:true,[valueKey]:requests[0].target};
      else if(calc[key]?.enabled===true)calc[key]={...calc[key],enabled:false};
    }
    const candidate={...bridge,nativeDescriptor:{...bridge.nativeDescriptor,parameters}};
    const decoded=planNativeXYLinearRegression([candidate],{...options,predictionReportImport:true});
    if(!decoded?.predictionSettings||decoded.deferredNativeOutputs.length) return null;
    // The target identifier is ordinary owner identity, not a Prism
    // parameter. Compare the effective numerical requests, not its spelling.
    const semantic=settings=>({
      includeUnknowns:settings.includeUnknowns,confidenceLevel:settings.confidenceLevel,
      forwardInterval:settings.forwardInterval,inverseInterval:settings.inverseInterval,
      targets:settings.targets.map(item=>[item.direction,item.target]).sort((a,b)=>a[0].localeCompare(b[0]))
    });
    if(JSON.stringify(semantic(decoded.predictionSettings))!==JSON.stringify(semantic(target))) return null;
    return {analysisId:origin.analysisId,parameters,
      changed:JSON.stringify(calc)!==JSON.stringify(bridge.nativeDescriptor.parameters.content.calc),
      predictionSettings:decoded.predictionSettings};
  }

  function planNativeOlsCurveConfidenceParameterEdit(bridges,options,targetLevel){
    if(![90,95].includes(targetLevel)||options?.projectionOnly||options?.summarySnapshot
      ||!Array.isArray(bridges)||bridges.length!==1) return null;
    const origin=planNativeXYLinearRegression(bridges,options),bridge=parameterOnlyBridge(bridges[0]);
    if(bridge?.nativeDescriptor.sourceTable?.dataFormat!=='y_replicates'
      ||bridge.nativeDescriptor.sourceTable.datasetIds.length!==1
      ||!origin||origin.deferredNativeOutputs.length||origin.observationUnit!=='individual'
      ||origin.controls.showCI!==true||![90,95].includes(origin.controls.curveConfidenceLevel)
      ||!isNativeAnalysisCalculated(bridge)
      ||bridge.nativeDescriptor.source?.parameters!=='analyses/'+bridge.analysisId+'/parameters.json') return null;
    const parameters=cloneJson(bridge.nativeDescriptor.parameters);
    parameters.content.graph.regressionLineBands.level=targetLevel;
    const candidate={...bridge,nativeDescriptor:{...bridge.nativeDescriptor,parameters}};
    const decoded=planNativeXYLinearRegression([candidate],options);
    const expected={...origin,controls:{...origin.controls,curveConfidenceLevel:targetLevel}};
    if(JSON.stringify(decoded)!==JSON.stringify(expected)) return null;
    return {analysisId:origin.analysisId,parameters,changed:origin.controls.curveConfidenceLevel!==targetLevel};
  }

  // Recompute the qualified curve from the native observation roles, using
  // the ordinary estimator. The cache is evidence only; it is never used
  // as the source of the native numerical results.
  function verifyNativeOlsCurveConfidenceReport(bridge,options,level,payload){
    const engine=Shared.regressionTools;
    const bound=resolveNativeXYOwnerObservations(bridge,options);
    if(!engine||!bound||bound.datasetIds.length!==1||bound.source.dataFormat!=='y_replicates'
      ||decodeNativeLinearOptions(bridge.nativeDescriptor.parameters,bound.source.dataFormat)?.observationUnit!=='individual'
      ||![90,95].includes(level)) return false;
    const summaries=payload?.config?.regression?.seriesSummaries;
    const actual=payload?.type==='scatter'?payload.config.stats?.precomputedStats?.regression:
      payload?.type==='line'&&summaries?.length===1?summaries[0].summary:null;
    const fitted=engine.fitRegression(bound.points,{mode:'linear',method:'ols',alpha:.05,
      observationUnit:'individual',fitSpec:{curveConfidenceLevel:level}});
    const expected=engine.createSummary(fitted);
    if(!actual||!expected||fitted.ok===false||actual.mode!==expected.mode
      ||actual.fitMethod!==expected.fitMethod||actual.metrics?.sampleSize!==expected.metrics.sampleSize
      ||!actual.intervals?.summary||!expected.intervals?.summary) return false;
    const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)
      &&Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b));
    const a=actual.coefficientStats,b=expected.coefficientStats;
    return Array.isArray(a)&&a.length===b.length&&b.length>0
      &&b.every((term,i)=>a[i]?.term===term.term
        &&['estimate','ciLow','ciHigh'].every(key=>near(a[i][key],term[key])))
      &&['alpha','tCritical','degreesOfFreedom'].every(key=>near(actual.intervals[key],expected.intervals[key]))
      &&['ciMin','ciMax','piMin','piMax'].every(key=>near(actual.intervals.summary[key],expected.intervals.summary[key]));
  }

  // Independently recompute from the canonical native observations using
  // the ordinary estimator and report planner, not the saved fit cache.
  function verifyNativeLinearPredictionReport(bridge,options,settings,report,evidence){
    const engine=Shared.regressionTools;
    const bound=resolveNativeXYOwnerObservations(bridge,{...options,includeRowUnits:true});
    if(!engine||!bound||bound.datasetIds.length!==1||bound.source.dataFormat!=='y_single'
      ||report?.status!=='ok'||!Array.isArray(report.outcomes)||!report.outcomes.length
      ||!evidence||report.sourceIdentity!==evidence.sourceIdentity
      ||report.sourceRevision!==evidence.sourceRevision) return false;
    const cells=options.sourceBinding.sourceCellMap.sourceCells[1];
    const nativeY=bound.datasetIds[0];
    const xIndex=cells.findIndex(cell=>cell?.role==='x'&&nativeId(cell.datasetUid)===bound.xId);
    const yIndex=cells.findIndex(cell=>cell?.role==='y'&&nativeId(cell.datasetUid)===nativeY);
    const x=evidence.columnIds[xIndex],y=evidence.columnIds[yIndex];
    if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||x===y) return false;
    const datasetId=report.outcomes[0].datasetId;
    const sourceDataset={datasetId,sourceIdentity:evidence.sourceIdentity,
      sourceRevision:evidence.sourceRevision,xColumnIds:[x],columnIds:[y]};
    const predictionTargets=[];
    if(settings.includeUnknowns){
      for(const row of bound.rowUnits){
        const value=row.datasets[nativeY][0].value;
        const forward=row.x!==null&&value===null;
        const inverse=row.x===null&&value!==null;
        if(!forward&&!inverse) continue;
        const rowId=evidence.rowIds[row.rowIndex];
        if(!Number.isSafeInteger(rowId)) return false;
        predictionTargets.push({sourceDataset,sourceBinding:{rowId,xColumnIds:[x],columnIds:[y]},
          direction:forward?'forward':'inverse',target:forward?row.x:value,newObservationCount:1});
      }
    }
    const model=engine.fitRegression(bound.points,{mode:'linear',method:'ols',alpha:.05});
    if(!model||model.ok===false) return false;
    // Only independently computed estimates and confidence endpoints
    // have a numerical tolerance. Physical identities, request values,
    // revision, count and confidence level must agree exactly.
    const near=(a,b,key='')=>{
      if(typeof a==='number'||typeof b==='number'){
        if(!Number.isFinite(a)||!Number.isFinite(b)) return false;
        return ['estimate','lower','upper'].includes(key)
          ?Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b)):Object.is(a,b);
      }
      return a===b||!!(a&&b&&typeof a==='object'&&typeof b==='object'
        &&Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length
        &&Object.keys(a).every(name=>Object.hasOwn(b,name)&&near(a[name],b[name],name)));
    };
    try{
      const expected=engine.buildXYPredictionReport({settings,series:[{datasetId,sourceDataset,model,predictionTargets}],
        sourceIdentity:evidence.sourceIdentity,sourceRevision:evidence.sourceRevision,fitSignature:report.fitSignature});
      return expected?.status==='ok'&&near(report,expected)
        &&expected.outcomes.every(row=>row.interval==='none'||(row.intervalStatus==='available'&&row.confidenceSet?.kind==='bounded'));
    }catch(error){if(error instanceof TypeError)return false;throw error;}
  }

  // Native XY OLS and correlation use the same original-observation authority;
  // each analysis still validates its own *statistical* options independently.
  function planNativeXYLinearRegression(bridges, options = {}){
    if(options.projectionOnly === true || !Array.isArray(bridges) || bridges.length !== 1) return null;
    const bridge = parameterOnlyBridge(bridges[0]);
    const entered = !!options.summarySnapshot;
    const nativeCalc=bridge?.nativeDescriptor?.parameters?.content?.calc;
    const inspectPrediction=options.predictionReportImport===true&&!entered
      &&(nativeCalc?.interpolation===true||nativeCalc?.xCI?.enabled===true||nativeCalc?.yCI?.enabled===true);
    const bound = entered ? resolveNativeXYOwnerMoments(bridge,options)
      : resolveNativeXYOwnerObservations(bridge,{...options,includeRowUnits:inspectPrediction});
    if(!bound) return null;
    const {descriptor,source,datasetIds,xId,observationGroups} = bound;
    if(bridge?.analysisClass !== 'SIMPLE_LINEAR_REGRESSION' || bridge.settings?.modelId !== 'linear') return null;
    const recipe = decodeNativeLinearOptions(descriptor.parameters, source.dataFormat, entered);
    if(!recipe) return null;
    // Raw observation identity remains individual. The mean-unit fit uses
    // one response per physical source row, including duplicate X values.
    const countFitUnits = group => recipe.observationUnit === 'mean'
      ? new Set(group.observations.map(point=>point.sourceRowIndex)).size
      : group.observationCount;
    if(observationGroups.some(group=>countFitUnits(group)<3 || group.observations.length < (entered?2:3)
      || new Set(group.observations.map(point=>point.x)).size<2)) return null;
    const {confidenceLevel, controls} = recipe;
    const predictionSettings=inspectPrediction?planNativeLinearPredictionImport(bound,recipe):null;
    const deferredNativeOutputs=predictionSettings?[]:recipe.deferredNativeOutputs;
    return {
      analysisId: bridge.analysisId,
      ...(predictionSettings?{predictionSettings}:{}),
      // Native band selection is separate from the core coefficient policy.
      confidenceLevel, controls,
      ...(datasetIds.length===1 ? {sourceDatasetId:datasetIds[0]} : {sourceDatasetIds:datasetIds.slice()}),
      sourceXDatasetId:xId,
      observationCount:observationGroups.reduce((total,group)=>total+countFitUnits(group),0),
      ...(recipe.observationUnit ? {observationUnit:recipe.observationUnit} : {}),
      coverage: deferredNativeOutputs.length ? 'core-fit-only' : 'full-ols-fit',
      deferredNativeOutputs
    };
  }

  // A native XY correlation is X-versus-one-Y, not an all-vs-all column
  // Heatmap. The X UUID (native column -1), paired Y UUID and source map must
  // all agree. Only the observed two-sided CONTROL_VS_ALL schema is executable.
  function planNativeXYCorrelation(bridges, options = {}){
    if(options.projectionOnly === true || !Array.isArray(bridges) || bridges.length !== 1) return null;
    const bridge = parameterOnlyBridge(bridges[0]);
    const bound = resolveNativeXYOwnerObservations(bridge,
      { ...options, includeRowUnits: false });
    if(!bound || bound.datasetIds.length !== 1
      || options.component !== 'scatter' || bound.source.dataFormat !== 'y_single') return null;
    const { descriptor, datasetId, xId, points } = bound;
    const content = descriptor.parameters?.content;
    const design = content?.pairwiseDesign;
    const output = content?.output;
    const opts = content?.options;
    const onlyKeys = (value, keys) => value && typeof value === 'object'
      && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key));
    const validColumn = (value, uid, index) => onlyKeys(value, ['uid','idx','title'])
      && nativeId(value.uid) === uid && value.idx === index;
    const selected = design?.selectedPairID;
    const method = content?.experimentalDesign === 'NONPARAMETRIC' ? 'spearman'
      : content?.experimentalDesign === 'PARAMETRIC' ? 'pearson' : null;
    if(bridge?.analysisClass !== 'CORRELATION'
      || descriptor.parameters?.$id !== 'analyses/correlation/parameters.schema.json'
      || !method || points.length < 4
      || !onlyKeys(content, ['experimentalDesign','pairwiseDesign','graph','options','output'])
      || !onlyKeys(design, ['type','controlID','selectedPairID'])
      || design.type !== 'CONTROL_VS_ALL'
      || !onlyKeys(design.controlID, ['col'])
      || !validColumn(design.controlID.col, xId, -1)
      || !Array.isArray(selected) || selected.length !== 2
      || !onlyKeys(selected[0], ['col']) || !onlyKeys(selected[1], ['col'])
      || !validColumn(selected[0].col, xId, -1)
      || !validColumn(selected[1].col, datasetId, 0)
      || !onlyKeys(content.graph, ['heatMap']) || content.graph.heatMap !== false
      || !onlyKeys(opts, ['excludeIncompleteRows','pValueTailType','confidenceLevel'])
      // For exactly one X/Y pair, complete-row and pairwise deletion use
      // the same included observations. Keep multi-Y policies separate.
      || typeof opts.excludeIncompleteRows !== 'boolean'
      // For a wider source table, complete-row deletion can depend on Y
      // datasets NOT present in this owner's projection. Never equate it
      // to pairwise deletion without the complete original source mask.
      || (opts.excludeIncompleteRows && bound.sourceDatasetIds.length !== 1)
      || opts.pValueTailType !== 'P_VALUE_TWO_TAILED'
      || ![90,95,99].includes(opts.confidenceLevel)
      || !onlyKeys(output, ['significantDigitCount','pValueStyle'])
      || (output.significantDigitCount !== undefined
        && (!Number.isInteger(output.significantDigitCount)
          || output.significantDigitCount < 1 || output.significantDigitCount > 15))
      || (output.pValueStyle !== undefined
        && (!onlyKeys(output.pValueStyle, ['type','decimalDigitCount'])
          || !['UNKNOWN','FIXED','SCIENTIFIC','P_VALUE_STYLE_GP'].includes(output.pValueStyle.type)
          || (output.pValueStyle.decimalDigitCount !== undefined
            && (!Number.isInteger(output.pValueStyle.decimalDigitCount)
              || output.pValueStyle.decimalDigitCount < 0))))) return null;
    return {
      analysisId: bridge.analysisId, method, confidenceLevel: opts.confidenceLevel,
      missingnessPolicy: opts.excludeIncompleteRows ? 'complete-row' : 'pairwise',
      // This calibration is an explicit statistical setting, not a Prism
      // computed result. The ordinary Graphitix engine also supports its
      // default permutation calibration independently.
      pValueCalibration: 'asymptotic-t',
      sourceDatasetId: datasetId, sourceXDatasetId: xId,
      observationCount: points.length
    };
  }

  // A native graph can have multiple Y datasets, each with an independent
  // OLS analysis. The existing Line engine fits each statistical series
  // independently, so *uniform* native OLS definitions can share its normal
  // owner controls. Non-uniform methods still require per-series controls and
  // results ownership; never collapse them into a global fit.
  function planNativeXYUniformLineBatch(bridges, options){
    if(options.component !== 'line' || options.projectionOnly === true
      || !Array.isArray(bridges) || bridges.length < 2) return null;
    const visibleIds = (options.summarySnapshot ? options.analysisSource?.datasetIds || [] : options.sourceBinding?.viewDatasetIds || []).map(nativeId);
    if(!visibleIds.length || visibleIds.some(id => !id)
      || new Set(visibleIds).size !== visibleIds.length) return null;
    const plans = bridges.map(bridge => planNativeXYLinearRegression([bridge], {
      ...options, allowOwnedSubsetExecution:true
    }));
    if(plans.some(plan => !plan) || plans.length !== visibleIds.length) return null;
    const byDatasetId = new Map();
    for(const plan of plans){
      if(byDatasetId.has(plan.sourceDatasetId)) return null;
      byDatasetId.set(plan.sourceDatasetId, plan);
    }
    if(visibleIds.some(id => !byDatasetId.has(id))
      || new Set(plans.map(plan => plan.sourceXDatasetId)).size !== 1
      || plans.some(plan => plan.confidenceLevel !== 95
        || plan.controls.regressionMode !== 'linear'
        || plan.controls.fitMethod !== 'ols'
        || !!plan.controls.showCI !== !!plans[0].controls.showCI
        || !!plan.controls.showPI !== !!plans[0].controls.showPI
        || plan.controls.curveConfidenceLevel !== plans[0].controls.curveConfidenceLevel
        || plan.observationUnit !== plans[0].observationUnit)) return null;
    const datasets = visibleIds.map(id => byDatasetId.get(id));
    return { version:2, status:'supported', mode:'uniform-line-ols',
      regression:null, correlation:null,
      datasets,
      inference:{regressionConfidenceLevel:95,associationConfidenceLevel:null},
      analysisIds:datasets.map(plan => plan.analysisId) };
  }

  // Coordinate complete native XY requests *before* changing any owner state.
  // Association, OLS and other model classes cannot overwrite each other's
  // controls. Multi-Y execution is allowed only where a component's ordinary
  // per-series engine already implements the same statistical method for all
  // datasets, with every source UUID explicitly accounted for.
  function planNativeXYAnalysisBatch(bridges, options = {}){
    const eligible = (Array.isArray(bridges) ? bridges : []).filter(Boolean);
    const linear = eligible.filter(item => item.analysisClass === 'SIMPLE_LINEAR_REGRESSION');
    const associations = eligible.filter(item => item.analysisClass === 'CORRELATION');
    if(eligible.length === 1 && eligible[0].analysisClass === 'NONLINEAR_REGRESSION'){
      const regression = planNativeXYConcentration4PL(eligible, options);
      if(regression) return {version:2,status:'supported',mode:'single-xy',regression,correlation:null,
        inference:{regressionConfidenceLevel:regression.confidenceLevel,associationConfidenceLevel:null},
        analysisIds:[regression.analysisId]};
    }
    if(!linear.length && !associations.length) return eligible.length ? {version:2,status:'unsupported',reason:'native-xy-model-not-validated'} : null;
    const other = eligible.filter(item => !['SIMPLE_LINEAR_REGRESSION','CORRELATION'].includes(item.analysisClass));
    if(other.length) return {
      version:2, status:'conflict', reason:'native-xy-model-classes-overlap'
    };
    if(linear.length > 1 || associations.length > 1){
      if(linear.length > 1 && !associations.length){
        const uniform = planNativeXYUniformLineBatch(linear, options);
        if(uniform) return uniform;
      }
      return { version:2, status:'ambiguous', reason:'multiple-native-definitions-for-one-owner' };
    }
    const regression = linear.length ? planNativeXYLinearRegression(linear, options) : null;
    const correlation = associations.length && !options.summarySnapshot ? planNativeXYCorrelation(associations, options) : null;
    // An unsupported method must block the complete batch, regardless of
    // its order. The preserved native descriptors are parameter-only.
    if((linear.length && !regression) || (associations.length && !correlation)) return {
      version:2, status:'unsupported', reason:'native-xy-analysis-source-or-options-not-validated'
    };
    if(regression && correlation && (
      regression.sourceDatasetId !== correlation.sourceDatasetId
      || regression.sourceXDatasetId !== correlation.sourceXDatasetId)) return {
      version:2, status:'conflict', reason:'independent-source-identities'
    };
    return { version:2, status:'supported', mode:'single-xy', regression, correlation,
      inference: {
        regressionConfidenceLevel: regression?.confidenceLevel ?? null,
        associationConfidenceLevel: correlation?.confidenceLevel ?? null
      },
      analysisIds: [regression?.analysisId, correlation?.analysisId].filter(Boolean) };
  }

  // A verified native graph with a visible OLS fit requires a computation
  // even when its transport stores no calculated-results flag (PZFX).
  // This import-only receipt must agree with the live source binding and
  // the ordinary owner planner; it never becomes a persisted result.
  function planSelectedNativeOlsGraph(result, bridges, options){
    const plan = result?.prismNativeOlsGraphPlan;
    const source = options.sourceBinding;
    const fail = () => ({version:2,status:'unsupported',reason:'native-ols-graph-owner-binding-not-verified'});
    if(!plan) return null;
    if(![source?.viewDatasetIds,source?.datasetIds,source?.graphDatasetIds,source?.graphPlotIds,
      plan.observedSourceDatasetIds,plan.observedResultDatasetIds,plan.observedPlotIds,
      plan.verifiedFitPlotIds,plan.omittedPlotIds].every(Array.isArray)) return fail();
    const sourceIds = source.viewDatasetIds;
    const graphIds = source?.graphDatasetIds || [];
    const plotIds = source?.graphPlotIds?.map(value=>value == null ? '' : String(value)) || [];
    const observed = plan.observedSourceDatasetIds || [];
    const observedResults = plan.observedResultDatasetIds || [];
    const observedPlots = plan.observedPlotIds || [];
    const fitPlots = plan.verifiedFitPlotIds || [];
    const omitted = plan.omittedPlotIds || [];
    if((plan.graphType && plan.graphType!==options.component)
      || !source?.graphId || source.graphId !== plan.graphId
      || source.dataSheetId !== plan.sourceSheetId || result.prismTableId !== plan.sourceSheetId
      || source.tableType !== 'xy' || options.summarySnapshot
      || sourceIds.length !== 1 || !sourceIds[0] || observed.length !== 1 || observed[0] !== sourceIds[0]
      || observedResults.length !== 1 || observedResults[0] !== sourceIds[0]
      || graphIds.length !== 2 || new Set(graphIds).size !== 2 || !graphIds.includes(sourceIds[0])
      || graphIds.some(id => !id)
      || source.datasetIds.length !== 1 || source.datasetIds[0] !== sourceIds[0]
      || plotIds.length !== 2 || plotIds.some(id=>!id) || new Set(plotIds).size !== 2
      || observedPlots.length !== 1 || observedPlots[0] == null
      || fitPlots.length !== 1 || fitPlots[0] == null || omitted.length !== 1
      || String(omitted[0]) !== String(fitPlots[0])
      || plotIds[graphIds.indexOf(sourceIds[0])] !== String(observedPlots[0])
      || plotIds[1-graphIds.indexOf(sourceIds[0])] !== String(fitPlots[0])) return fail();
    const selected = bridges.filter(bridge=>bridge.analysisId === plan.analysisId
      && bridge.analysisClass === 'SIMPLE_LINEAR_REGRESSION');
    const batch = planNativeXYAnalysisBatch(selected,options);
    if(batch?.status !== 'supported' || batch.regression?.sourceDatasetId !== sourceIds[0]
      || batch.regression?.analysisId !== plan.analysisId
      || batch.regression?.sourceXDatasetId !== source.xDatasetId) return fail();
    return batch;
  }

  function planXYOwnerImport(result, component, rows, summarySnapshot = null){
    const source = result?.prismSourceBinding;
    const analysisSource = summarySnapshot ? normalizeIndependentAnalysisSource(result?.analysisSource) : null;
    const bridges = createNativeAnalysisBridges(result?.prismAnalyses, {
      analysisClasses:['NONLINEAR_REGRESSION','SIMPLE_LINEAR_REGRESSION','LINEAR_REGRESSION','CORRELATION'],
      sourceSheetId:analysisSource?.sheetId || result?.prismTableId,
      sourceDatasetIds:analysisSource?.datasetIds || [...(source?.viewDatasetIds || source?.datasetIds || []),
        ...(source?.graphDatasetIds || [])]
    });
    const options = {component, sourceBinding:source, analysisSource, summarySnapshot, rows,
      exclusions:result?.prismExclusions,predictionReportImport:true};
    let batch = planNativeXYAnalysisBatch(bridges,options);
    const selectedGraph = planSelectedNativeOlsGraph(result,bridges,options);
    // Keep an already compatible OLS+association batch. If another recipe
    // conflicts, the graph's independently verified fit has priority; all
    // definitions remain retained as parameter bridges for the owner.
    if(selectedGraph && (selectedGraph.status !== 'supported' || batch?.status !== 'supported'
      || batch.regression?.analysisId !== selectedGraph.regression.analysisId)) batch = selectedGraph;
    const recomputeRequested = batch?.status === 'supported'
      && (selectedGraph?.status === 'supported' || (batch.analysisIds.length > 0
        && batch.analysisIds.every(id=>isNativeAnalysisCalculated(bridges.find(bridge=>bridge.analysisId===id)))));
    // Raw owners have the document-wide analysis inventory. A detached typed
    // owner must also retain same-sheet definitions that it cannot execute.
    const retained = analysisSource ? (result?.prismAnalyses || [])
      .filter(definition=>definition.sourceSheetIds?.includes(analysisSource.sheetId))
      .map(createNativeAnalysisBridge).filter(Boolean) : bridges;
    return {bridges:retained,batch,recomputeRequested:recomputeRequested === true};
  }

  // Analysis ownership is defined by native UUIDs, never the graph title, tab
  // position, or the currently active component. Keep unhandled definitions
  // visible rather than interpreting unknown Prism options as defaults.
  async function discover({ document, sourceSheets, readJson, index = null }){
    const output = [];
    const ids = Array.isArray(document?.sheets?.analyses) ? document.sheets.analyses : [];
    const sources = sourceSheets instanceof Map ? sourceSheets : new Map(sourceSheets || []);
    for(const id of ids){
      if(typeof id !== 'string' || !id) continue;
      const indexed = index?.analysesByUid?.get(id) || index?.analysesByUid?.get(String(id)) || null;
      const sheet = indexed?.raw || await readJson(`analyses/${id}/sheet.json`);
      const parameters = indexed?.parameters || await readJson(`analyses/${id}/parameters.json`);
      // Never read results.json in the application. It is retained byte-for-byte
      // only in the original Prism source archive for safe round-tripping.
      if(!sheet || !parameters) continue;
      const declaredResultViews = Array.isArray(sheet.resultSheets) ? sheet.resultSheets : [];
      const resultViews = declaredResultViews.map(ref => {
        const resultUid = typeof ref === 'string' ? ref : ref?.uid;
        const indexedView = indexed?.resultViews?.find(view => String(view?.uid) === String(resultUid));
        const indexedSheet = indexedView?.raw?.dataSheet
          ? index?.sheetsByUid?.get?.(String(indexedView.raw.dataSheet))
          : null;
        return {
          uid: String(resultUid || ''),
          locator: indexedView?.locator || `analyses/${id}/result_sheets/${resultUid}.json`,
          declaration: cloneJson(ref),
          raw: cloneJson(indexedView?.raw || null),
          dataSheet: String(indexedView?.raw?.dataSheet || ''),
          sheet: cloneJson(indexedSheet?.raw || null),
          dataSetIds: Array.isArray(indexedSheet?.raw?.table?.dataSets)
            ? indexedSheet.raw.table.dataSets.map(nativeId).filter(Boolean) : [],
          xDataSet: nativeId(indexedSheet?.raw?.table?.xDataSet),
          xDataSetMetadata: cloneJson(index?.datasetsByUid?.get?.(nativeId(indexedSheet?.raw?.table?.xDataSet))?.metadata || null),
          dataSetMetadata: (Array.isArray(indexedSheet?.raw?.table?.dataSets)
            ? indexedSheet.raw.table.dataSets : []).map(uid => cloneJson(
              index?.datasetsByUid?.get?.(nativeId(uid))?.metadata || null)),
          datasetIds: [
            ...(Array.isArray(indexedSheet?.raw?.table?.dataSets) ? indexedSheet.raw.table.dataSets : []),
            indexedSheet?.raw?.table?.xDataSet
          ].map(nativeId).filter(Boolean),
        };
      });
      for(const view of resultViews){
        if(view.raw || !view.uid) continue;
        view.raw = cloneJson(await readJson(view.locator));
        view.dataSheet = String(view.raw?.dataSheet || '');
      }
      for(const view of resultViews){
        if(view.sheet || !view.dataSheet) continue;
        const indexedSheet = index?.sheetsByUid?.get?.(view.dataSheet);
        view.sheet = cloneJson(indexedSheet?.raw || await readJson(`data/sheets/${view.dataSheet}/sheet.json`));
        view.datasetIds = [
          ...(Array.isArray(view.sheet?.table?.dataSets) ? view.sheet.table.dataSets : []),
          view.sheet?.table?.xDataSet
        ].map(nativeId).filter(Boolean);
        view.dataSetIds = Array.isArray(view.sheet?.table?.dataSets)
          ? view.sheet.table.dataSets.map(nativeId).filter(Boolean) : [];
        view.xDataSet = nativeId(view.sheet?.table?.xDataSet);
      }
      const sourceLocators = {
        sourceHash: String(index?.sourceHash || ''),
        sheet: `analyses/${id}/sheet.json`,
        parameters: `analyses/${id}/parameters.json`,
        results: `analyses/${id}/results.json`,
        resultViews: resultViews.map(view => String(view.locator || '')).filter(Boolean)
      };
      const sheetIds = indexed?.inputSheets || (sheet.inputSheets || []).map(nativeId).filter(Boolean);
      const datasetIds = indexed?.inputRefs?.map(ref => nativeId(ref.uid)).filter(Boolean)
        || (sheet.inputDataSets || []).map(nativeId).filter(Boolean);
      const source = sheetIds.length === 1 ? sources.get(sheetIds[0]) : null;
      const sourceIds = Array.isArray(source?.table?.dataSets)
        ? source.table.dataSets.map(nativeId).filter(Boolean) : [];
      const bound = !!source && sheetIds.length === 1 && datasetIds.length > 0
        && datasetIds.every(uid => typeof uid === 'string' && sourceIds.includes(uid))
        && new Set(datasetIds).size === datasetIds.length;
      const sourceTable = bound ? {
        sheetId: sheetIds[0], format: String(source.table.format || ''),
        ...(source.table.dataFormat ? { dataFormat: String(source.table.dataFormat) } : {}),
        ...(nativeId(source.table.xDataSet) ? { xDataSet: nativeId(source.table.xDataSet) } : {}),
        datasetIds: source.table.dataSets.map(nativeId),
        ...(nativeId(source.table.rowTitlesDataSet)
          ? { rowTitlesDataSet: nativeId(source.table.rowTitlesDataSet) } : {})
      } : null;
      const mapping = mapNativeAnalysisParameters({
        sheet, parameters, sourceTable, inputSheets: sheetIds, inputDatasets: datasetIds
      });
      const content = parameters.content || {};
      output.push({
        id, title: String(sheet.title || ''), analysisClass: String(sheet.analysisClass || ''),
        parameterSchema: String(parameters.$id || ''),
        experimentalDesign: String(content.experimentalDesign || ''),
        sourceSheetIds: sheetIds.filter(Boolean), datasetIds: datasetIds.filter(Boolean),
        nativeDescriptor: {
          uid: String(indexed?.uid || sheet.uid || id),
          sheet: cloneJson(sheet), parameters: cloneJson(parameters),
          resultViews, inputSheets: sheetIds.filter(Boolean), inputDatasets: datasetIds.filter(Boolean),
          source: sourceLocators, sourceTable
        },
        ...mapping
      });
    }
    return output;
  }

  function normalizeIndependentAnalysisSource(value){
    const sheetId = nativeId(value?.sheetId);
    const datasetIds = Array.isArray(value?.datasetIds) ? value.datasetIds.map(nativeId) : [];
    const xDatasetId = nativeId(value?.xDatasetId);
    return sheetId && datasetIds.length && datasetIds.every(Boolean) && new Set(datasetIds).size === datasetIds.length
      && (!xDatasetId || !datasetIds.includes(xDatasetId))
      ? { sheetId, datasetIds, ...(xDatasetId ? {xDatasetId} : {}) } : null;
  }

  function forIndependentSummary(definitions, source, schema, requestedAnalysisId = ''){
    const projection = normalizeIndependentAnalysisSource(source);
    const xy = ['xy','xy-labelled'].includes(schema?.layout);
    const valid = projection && (xy
      ? Shared.summaryData?.supportsXYMeanRegression('scatter',schema) && !!projection.xDatasetId
        && projection.datasetIds.length===schema.datasets
      : Shared.summaryData?.supportsIndependentMeanInference('box',schema)
        && (schema.layout==='column' ? projection.datasetIds.length===schema.datasets
          : schema.layout==='grouped' && projection.datasetIds.length===schema.datasets/schema.conditionsPerGroup));
    const candidates = (Array.isArray(definitions) ? definitions : []).map(parameterOnlyDefinition).filter(Boolean)
      .filter(definition => projection && definition.sourceSheetIds.length === 1 && definition.sourceSheetIds[0] === projection.sheetId);
    const expectedFormat = schema?.format?.uncertainty === 'sd' ? 'y_sd_n' : 'y_se_n';
    const uniqueIds = new Set(candidates.map(definition => definition.id)).size === candidates.length;
    const admitted = candidates.map(definition => {
      const table = definition.nativeDescriptor.sourceTable;
      const compatible = valid && uniqueIds && table?.dataFormat === expectedFormat
        && projection.datasetIds.every(id=>table.datasetIds.includes(id))
        && (xy ? table.format==='xy' && table.xDataSet===projection.xDatasetId
          : definition.engine==='box' && (schema.layout==='column' ? definition.analysisClass!=='TWO_WAY_ANOVA'
            : definition.analysisClass==='TWO_WAY_ANOVA' && projection.datasetIds.length===definition.datasetIds.length
              && projection.datasetIds.every((id,index)=>id===definition.datasetIds[index])));
      return compatible ? definition : {...definition,status:'unsupported',reason:'summary-source-or-analysis-not-compatible'};
    });
    return forTable(admitted, projection?.sheetId, projection?.datasetIds, requestedAnalysisId);
  }

  function eligibleBoxPreference(bound, matrix, exclusions, summarySnapshot = null, sourceGeometry = null){
    const candidate = bound?.preferred;
    return candidate?.engine === 'box' && validateImportedBoxInput(candidate,matrix,exclusions,summarySnapshot,sourceGeometry)
      ? candidate : null;
  }

  // Native brackets may show only a subset of a calculated comparison
  // family. Do not change the family's multiplicity to emulate visibility.
  // The current ordinary display toggle represents the whole family.
  function projectComparisonPresentation(presentation, graph, definition){
    if(presentation?.status !== 'decoded' || presentation.graphFenId !== graph?.fenID
      || definition?.status !== 'supported' || definition.engine !== 'box'
      || presentation.labelMode !== 'stars' || !Array.isArray(presentation.pairs)
      || !definition.settings?.statsRunPairwise
      || !['all', 'reference'].includes(definition.settings.statsMode)
      || definition.settings.groupedStats || !isNativeAnalysisCalculated(definition)) return null;
    const twoSample = definition.analysisClass === 'T_TESTS_AND_NONPARAMETRIC';
    if(twoSample ? !orderedNativeTwoSampleColumns(definition)
      || definition.settings.statsMode !== 'all'
      : definition.analysisClass !== 'ONE_WAY_ANOVA') return null;
    const descriptor = definition.nativeDescriptor;
    const ids = definition.datasetIds.map(nativeId);
    const sourceIds = descriptor?.sourceTable?.datasetIds;
    const fenId = descriptor?.sheet?.fenID;
    if(!Array.isArray(sourceIds) || !Number.isInteger(fenId) || ids.length < 2
      || definition.sourceColumnIndexes?.length !== ids.length
      || new Set(ids).size !== ids.length
      || !ids.every(id => graph.inputDataSets?.includes(id))) return null;
    const key = (a, b) => JSON.stringify([a, b].sort());
    const expected = new Set();
    const ref = nativeId(definition.settings.referenceDatasetUid);
    for(let i = 0; i < ids.length; i++){
      for(let j = i + 1; j < ids.length; j++){
        if(definition.settings.statsMode === 'all' || [ids[i], ids[j]].includes(ref)){
          expected.add(key(ids[i], ids[j]));
        }
      }
    }
    const displayed = new Set();
    for(const pair of presentation.pairs){
      if(pair.analysisFenId !== fenId || !Array.isArray(pair.sourceColumns)
        || pair.sourceColumns.length !== 2 || pair.sourceColumns.some(index =>
          !Number.isInteger(index) || index < 0 || index >= sourceIds.length)) return null;
      const [a, b] = pair.sourceColumns.map(index => nativeId(sourceIds[index]));
      const pairKey = key(a, b);
      if(!expected.has(pairKey) || displayed.has(pairKey)) return null;
      displayed.add(pairKey);
    }
    return displayed.size && displayed.size === expected.size
      ? { showSignificanceBars: true, significanceLabelMode: presentation.labelMode } : null;
  }

  // Translate the verified legacy transport profile to the same canonical
  // parameter descriptor as modern Prism. The existing recipe validator,
  // source binding, owner calculation and recovery paths remain authoritative.
  function planLegacyComparisonImport(association, model, built, requestedAnalysisId = ''){
    const info = association?.binaryInfo, native = info?.comparisonPresentation;
    if(native?.status !== 'decoded' || native.graphFenId !== info.graphFenId
      || association.associationMethod !== 'dataset-references'
      || association.tableFormat !== 'column' || built?.meta?.dataFormat !== 'y_single'
      || built.meta.component !== 'box' || !Array.isArray(info.legacyAnalyses)
      || info.sourceAssociation?.status !== 'matched') return null;
    const tableId = info.sourceAssociation.tableId;
    const ids = association.dataSetIds;
    const nativeIds = info.sourceReferences?.ids;
    if(!Array.isArray(ids) || !Array.isArray(nativeIds) || ids.length !== nativeIds.length
      || info.sourceReferences.status !== 'present'
      || info.sourceAssociation.tableName !== model.title
      || !ids.every((id,index) => info.sourceAssociation.columnIndices[index] === index)) return null;
    const fenIds = new Set(native.pairs.map(pair => pair.analysisFenId));
    if(fenIds.size !== 1) return null;
    const matches = info.legacyAnalyses.filter(analysis => fenIds.has(analysis.fenId));
    if(matches.length !== 1) return null;
    const analysis = matches[0], recipe = analysis.recipe;
    if(analysis.tableId !== tableId || analysis.tableName !== model.title
      || analysis.datasetIds.length !== ids.length
      || analysis.datasetIds.some((id,i) => id !== nativeIds[i] || analysis.sourceSlots[i] !== i)
      || analysis.sourceSlots.length !== ids.length) return null;
    const pairs = native.pairs.map(pair => ({
      ...pair, sourceColumns: pair.sourceColumns.map(index => analysis.comparisonSlots[index] ?? -1)
    }));
    const presentation = {...native, pairs};
    const uid = info.sourceLocator.replace(/:graph:\d+$/, `:analysis:${analysis.fenId}`);
    const sheet = { uid, title: analysis.title, fenID: analysis.fenId, analysisClass: 'ONE_WAY_ANOVA',
      isAllDataAnalyzed: true, isCalculated: true, inputSheets: [tableId], inputDataSets: ids.slice() };
    const parameters = {
      $id: 'analyses/one_way_anova/parameters.schema.json',
      content: {
        experimentalDesign: recipe.design, calc: {modelComparisonAIC: false},
        repeatedMeasures: {method:'OPTIONAL', assumeSphericity:false,
          removeNonPositiveRandomEffects:true, useInitialValuesFromGLM:true},
        postTests: {type:'PAIRWISE_TESTS', pairwiseTests: {
          pairwiseDesign: {type:recipe.scope, controlID:{col:{uid:ids[recipe.referenceSlot]}}, selectedPairIDList:[]},
          multipleComparisons: {type:'STATISTICAL',
            statistical:{test:recipe.method, report:{adjustedPValues:true}, options:{significanceLevel:recipe.significanceLevel}},
            fdr:{test:'BENJAMINI_KRIEGER_YEKUTIELI',options:{discoveryLevel:0.05}},
            noCorrection:{options:{significanceLevel:0.05}}},
          graph:{differences:false,confidenceIntervals:false}, options:{swapDirection:false}
        }},
        residuals:{diagnostics:{normalityTests:false,heteroscedasticityTests:true}, graphs:{}},
        report:{descriptiveStatistics:false,goodnessOfFit:false}, graph:{ranks:false},
        output:{significantDigitCount:4,pValueStyle:{type:'P_VALUE_STYLE_GP',decimalDigitCount:6}}
      }
    };
    const descriptor = { uid, sheet, parameters, inputSheets:[tableId], inputDatasets:ids.slice(),
      source:{transport:'pzfx', locator:uid, parameterRecordOffset:analysis.recordOffset},
      sourceTable:{sheetId:tableId,format:'column',dataFormat:'y_single',datasetIds:ids.slice()} };
    const definition = parameterOnlyDefinition({nativeDescriptor:descriptor});
    const graph = {...association.graphSheet,fenID:info.graphFenId};
    const bound = forTable([definition], tableId, association.sourceProjection.datasetIds,
      requestedAnalysisId, {presentation,graph});
    const preferred = eligibleBoxPreference(bound,built.rows,built.exclusions);
    const comparison = projectComparisonPresentation(presentation, graph, preferred);
    return { analyses:bound.analyses, preferred, comparison };
  }

  function forTable(definitions, tableId, projectedDatasetIds, requestedAnalysisId = '', graphComparison = null){
    // Keep positional holes: sourceColumnIndexes must remain aligned with the
    // projected physical table even when a native slot has no usable ID.
    const ids = Array.isArray(projectedDatasetIds) ? projectedDatasetIds.map(nativeId) : [];
    const normalizedTableId = nativeId(tableId);
    const matching = (Array.isArray(definitions) ? definitions : [])
      .filter(def => {
        const sourceSheetMatch = Array.isArray(def?.sourceSheetIds)
          && def.sourceSheetIds.map(nativeId).includes(normalizedTableId);
        const sourceDatasetMatch = Array.isArray(def?.datasetIds)
          && def.datasetIds.map(nativeId).some(datasetId => ids.includes(datasetId));
        return sourceSheetMatch || sourceDatasetMatch;
      })
      .map(def => {
        const indexes = (Array.isArray(def.datasetIds) ? def.datasetIds : [])
          .map(nativeId).map(uid => ids.indexOf(uid));
        const canMap = indexes.every(n => n >= 0) && new Set(indexes).size === indexes.length;
        const refUid=nativeId(def.settings?.referenceDatasetUid);
        const refPosition=refUid ? (def.datasetIds || []).map(nativeId).indexOf(refUid) : -1;
        const referenceBound=!refUid || (refPosition>=0 && indexes[refPosition]>=0);
        const authorized=def.status==='supported' && canMap && referenceBound;
        return { ...def,
          // Dataset UUIDs identify where native inputs project even when the
          // analysis recipe is unsupported. Keep that safe mapping separate
          // from execution authorization and statsRef binding.
          sourceColumnIndexes:canMap?indexes:[],
          // Physical column indices are bound only at this owner-specific
          // projection boundary. Native descriptors never persist statsRef.
          settings:authorized && (refUid || (def.engine === 'dataViews'
            && Array.isArray(def.settings?.sourceColumnIndexes)))
            ? {...def.settings,...(refUid ? {statsRef:indexes[refPosition]} : {}),
              ...(def.engine === 'dataViews' && Array.isArray(def.settings?.sourceColumnIndexes)
                ? {sourceColumnIndexes:indexes.slice()} : {})}
            : def.settings,
          status:authorized?'supported':'unsupported',
          reason:!canMap?'projected-source-datasets-do-not-match'
            : !referenceBound?'native-reference-uuid-not-bound':def.reason };
      });
    // Never silently choose one of several saved statistical analyses.
    const candidates = matching.filter(def => def.status === 'supported');
    // A verified graph comparison family is stronger evidence than the
    // number of analyses attached to a table. Explicit user choice remains
    // authoritative. Ambiguous or incomplete references confer no authority.
    const presentation = graphComparison?.presentation;
    const analysisFenIds = new Set(presentation?.pairs?.map(pair => pair.analysisFenId));
    const graphDefinitions = analysisFenIds.size === 1
      ? (Array.isArray(definitions) ? definitions : []).filter(def =>
          analysisFenIds.has(def.nativeDescriptor?.sheet?.fenID)) : [];
    const graphCandidates = presentation?.status === 'decoded' && graphDefinitions.length === 1
      ? candidates.filter(def => def.id === graphDefinitions[0].id
          && def.sourceSheetIds?.map(nativeId).includes(normalizedTableId)
          && projectComparisonPresentation(presentation, graphComparison.graph, def)) : [];
    const requested = candidates.filter(def => def.id === requestedAnalysisId);
    const preferred = requestedAnalysisId
      ? (requested.length === 1 ? requested[0] : null)
      : graphComparison?.presentation?.status === 'decoded'
        ? (graphCandidates.length === 1 ? graphCandidates[0] : null)
        : (matching.length === 1 && candidates.length === 1 ? candidates[0] : null);
    return { analyses: matching, preferred };
  }

  // Bound the exact algorithm to the configuration for which we have
  // independently verified the Graphitix/Prism numerical equivalence.
  function validateExactMannWhitneySamples(groups){
    if(!Array.isArray(groups) || groups.length !== 2
      || groups.some(group => !Array.isArray(group) || !group.length
        || group.some(value => !Number.isFinite(value)))) return false;
    const [a, b] = groups;
    return a.length + b.length <= 200 && a.length * b.length <= 10000
      && new Set([...a, ...b]).size === a.length + b.length;
  }

  // Numeric source observations: blank means absent, malformed means invalid.
  function numericObservation(value){
    if(value == null || (typeof value === 'string' && !value.trim())) return null;
    if(typeof value === 'string' && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim())) return NaN;
    return typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  }

  // Graphitix exact Mann-Whitney needs untied pooled ranks. Check the actual
  // imported Box matrix and exclusions before proposing an automatic mode.
  function validateExactBoxInput(definition, rows, exclusions = {}){
    if(definition?.engine !== 'box' || definition.status !== 'supported'
      || definition?.sourceColumnIndexes?.length !== 2 || !Array.isArray(rows)) return false;
    const excluded = Array.isArray(exclusions) ? { cells: exclusions } : exclusions;
    const hasExclusions = !!(excluded?.rows?.length || excluded?.cols?.length || excluded?.cells?.length);
    // The existing HOT inclusion rule handles rows, columns and both cell
    // coordinate forms. If it is unavailable, do not silently count excluded
    // observations as included.
    const included = hasExclusions
      ? Shared.hot?.applyExclusionsToMatrix?.(rows, excluded) : rows;
    if(!Array.isArray(included)) return false;
    const groups = definition.sourceColumnIndexes.map(col => []);
    for(let r = 1; r < included.length; r++){
      for(let i = 0; i < groups.length; i++){
        const n = numericObservation(included[r]?.[definition.sourceColumnIndexes[i]]);
        if(n === null) continue;
        if(!Number.isFinite(n)) return false;
        groups[i].push(n);
      }
    }
    return validateExactMannWhitneySamples(groups);
  }

  const api = Object.freeze({ decodeCorrelationRecipe, readAnalysisParameterFields, validateAnalysisParameterOwner, planAnalysisParameterFields, readAnalysisOwnerTransition, planAnalysisOwnerTransition, planTwoSampleAnalysisTransition, planSourceDataCache, validatesSurvivalSourceEdit, planNativeOlsSourceCache, discover, forTable, validateExactBoxInput, createNativeAnalysisBridge, createNativeAnalysisBridges,
    summarizeNativeAnalysis, parameterOnlyDescriptor, parameterOnlyDefinition, parameterOnlyBridge,
    normalizeAnalysisEditIntent, isNativeAnalysisCalculated, selectCalculatedNativeImportBridge,
    queueNativeStatsImport, currentNativeStatsImport, completeNativeStatsImport,
    isValidatedMannWhitneyDefinition, regressionControlsForBridges,
    resolveNativeXYOwnerObservations, planNativeXYLinearRegression, planNativeLinearPredictionParameterEdit, planNativeLinearPredictionCacheTransition, planNativeOlsCurveConfidenceParameterEdit, planNativeOlsCurveConfidenceCacheTransition, planNativeOlsDisplaySupport, verifyNativeOlsCurveConfidenceReport, verifyNativeLinearPredictionReport, resolveNativeOlsPlotWitness,
    planNativeXYCorrelation, planNativeXYAnalysisBatch, planXYOwnerImport,
    computeDescriptiveStatisticsView, bindRowStatisticsSource, computeRowStatisticsView,
    readNativeSummaryLogFit, planNativeSummaryXGraph, planNativeXTransformGraph, planNativeFrequencyGraph, planNativeFrequencyRecipeCache, planNativeFrequencySourceCache, planNativeOnePhaseDecayGraph,
    planNativeRawDoseResponseGraph, planNativeSurvivalGraph, planNativeRocGraph, nativeRocLegendControlIssue, inspectNativeStatParameters,
    orderedNativeTwoSampleColumns, validateImportedBoxInput, eligibleBoxPreference, normalizeIndependentAnalysisSource, forIndependentSummary,
    projectComparisonPresentation, planLegacyComparisonImport });
  Shared.prismAnalyses = api;
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
